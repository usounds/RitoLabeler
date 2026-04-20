#!/usr/bin/env node
import { Command } from "commander";
import prompts from "prompts";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { execSync } from "node:child_process";
import * as ui8 from "uint8arrays";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { plcRequestToken, plcSetupLabeler } from "../scripts/plc.js";
import { declareLabeler } from "../scripts/declareLabeler.js";
import { resolvePdsFromIdentifier } from "../scripts/util.js";
import { getMultibasePublicKey } from "../core/crypto.js";

// @ts-ignore
import WRANGLER_JSONC_TEMPLATE from "../templates/wrangler.jsonc.template";
// @ts-ignore
import PACKAGE_JSON_TEMPLATE_STR from "../templates/package.json.template";
// @ts-ignore
import WORKER_TEMPLATE from "../templates/worker.ts.template";

const PACKAGE_JSON_TEMPLATE = JSON.parse(PACKAGE_JSON_TEMPLATE_STR);
declare const APP_VERSION: string;


async function createXrpcJwt(did: string, signingKeyHex: string, aud: string, lxm: string) {
  const privateKey = ui8.fromString(signingKeyHex, "hex");
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "ES256K", typ: "JWT" };
  const payload = {
    iss: did,
    aud: aud,
    exp: now + 600,
    lxm: lxm,
    jti: crypto.randomBytes(16).toString("hex")
  };

  const headerB64 = ui8.toString(ui8.fromString(JSON.stringify(header), "utf8"), "base64url");
  const payloadB64 = ui8.toString(ui8.fromString(JSON.stringify(payload), "utf8"), "base64url");
  const msg = ui8.fromString(`${headerB64}.${payloadB64}`, "utf8");
  
  // Need to import sha256 and k256Sign
  const { secp256k1 } = await import("@noble/curves/secp256k1.js");
  const { sha256 } = await import("@noble/hashes/sha2.js");
  const digest = sha256(msg);
  const sig = secp256k1.sign(digest, privateKey, { lowS: true, prehash: false });
  const sigB64 = ui8.toString(sig, "base64url");

  return `${headerB64}.${payloadB64}.${sigB64}`;
}

const program = new Command();

program
  .name("rito-labeler")
  .description("CLI to manage and deploy your Cloudflare Labeler")
  .version(APP_VERSION);

program
  .command("setup")
  .description("Initialize labeler configuration and register accounts")
  .action(async () => {
    console.log("Setting up your Rito Labeler...");

    const hasWrangler = await fs.access("wrangler.jsonc").then(() => true).catch(() => false) 
      || await fs.access("wrangler.json").then(() => true).catch(() => false);
    const hasIndex = await fs.access("src/index.ts").then(() => true).catch(() => false);

    if (!hasWrangler || !hasIndex) {
      const initRes = await prompts({
        type: "confirm",
        name: "init",
        message: "Project files are missing. Initialize/Repair project in this directory?",
        initial: true
      });

      if (initRes.init) {
        console.log("Initializing project files...");
        await fs.mkdir("src", { recursive: true });
        
        if (!hasWrangler) {
          await fs.writeFile("wrangler.jsonc", WRANGLER_JSONC_TEMPLATE);
          console.log("  → Created wrangler.jsonc");
        }
        
        if (!hasIndex) {
          await fs.writeFile("src/index.ts", WORKER_TEMPLATE);
          console.log("  → Created src/index.ts");
        }
        
        const hasPackageJson = await fs.access("package.json").then(() => true).catch(() => false);
        if (!hasPackageJson) {
          await fs.writeFile("package.json", JSON.stringify(PACKAGE_JSON_TEMPLATE, null, 2));
          console.log("  → Created package.json");
        }
        
        console.log("  → Project files ready.");
      }
    }

    // Integrated Setup Only
    console.log("\nStarting Rito Integrated Stack Registration (PDS + Labeler)...");
    
    // 1. Gather Basic Info
    const basicInfo = await prompts([
      {
        type: "text",
        name: "domain",
        message: "Labeler Account Handle (includes PDS and labeler endpoint):",
        validate: (v: string) => v.includes(".") || "Invalid domain"
      },
      {
        type: "password",
        name: "password",
        message: "Set Account Password (for logging in to apps):",
        validate: (v: string) => v.length >= 8 || "Password must be at least 8 characters"
      }
    ]);

    if (!basicInfo.domain || !basicInfo.password) return;

    const domain = basicInfo.domain;
    const did = `did:web:${domain}`;
    const handle = domain; // Automatically match handle to domain

    // 2. Generate Keys & Secrets
    console.log("\nStep 1/2: Generating cryptographic keys...");
    
    // Labeler Signing Key
    const labelerKey = new Uint8Array(32);
    crypto.randomFillSync(labelerKey);
    const labelerPrivHex = ui8.toString(labelerKey, "hex");

    // PDS Signing Key
    const pdsKey = new Uint8Array(32);
    crypto.randomFillSync(pdsKey);
    const pdsPrivHex = ui8.toString(pdsKey, "hex");
    const pdsPubMultibase = getMultibasePublicKey(pdsPrivHex);

    // JWT Secret for sessions
    const jwtSecret = crypto.randomBytes(32).toString("base64url");
    
    // PDS Password Hash
    const passwordHash = await bcrypt.hash(basicInfo.password, 10);

    console.log("  → All keys and secrets generated.");

    // 3. Save Configuration
    console.log("\nStep 2/2: Saving configuration...");
    
    const devVars = [
      `LABELER_SIGNING_KEY="${labelerPrivHex}"`,
      `PASSWORD_HASH="${passwordHash}"`,
      `JWT_SECRET="${jwtSecret}"`,
      `PDS_SIGNING_KEY="${pdsPrivHex}"`
    ].join("\n") + "\n";

    await fs.writeFile(".dev.vars", devVars);
    console.log("  → Configuration saved to .dev.vars");

    // Update wrangler.jsonc
    try {
      const wranglerFile = await fs.access("wrangler.jsonc").then(() => "wrangler.jsonc").catch(() => "wrangler.json");
      let wranglerRaw = await fs.readFile(wranglerFile, "utf8");
      
      wranglerRaw = wranglerRaw.replace(/DID_PLACEHOLDER/g, did);
      wranglerRaw = wranglerRaw.replace(/DOMAIN_PLACEHOLDER/g, domain);
      wranglerRaw = wranglerRaw.replace(/HANDLE_PLACEHOLDER/g, handle);
      wranglerRaw = wranglerRaw.replace(/PDS_SIGNING_KEY_PUBLIC_PLACEHOLDER/g, pdsPubMultibase);
      
      const subdomain = domain.split(".")[0];
      if (subdomain && wranglerRaw.includes('"name": "rito-labeler"')) {
        wranglerRaw = wranglerRaw.replace('"name": "rito-labeler"', `"name": "rito-labeler-${subdomain}"`);
      }
      
      await fs.writeFile(wranglerFile, wranglerRaw);
      console.log(`  → Updated ${wranglerFile} with integrated settings.`);
    } catch (e) {
      console.warn("  ⚠ Failed to update wrangler configuration automatically.");
    }

    console.log("\nSetup complete!");
    console.log("\x1b[31m%s\x1b[0m", "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!");
    console.log("\x1b[31m%s\x1b[0m", "  IMPORTANT SECURITY WARNING:");
    console.log("\x1b[31m%s\x1b[0m", "  The .dev.vars file contains your PRIVATE KEYS.");
    console.log("\x1b[31m%s\x1b[0m", "  Your PDS Password was hashed, but KEEP IT SAFE.");
    console.log("\x1b[31m%s\x1b[0m", "  - NEVER commit .dev.vars to Git.");
    console.log("\x1b[31m%s\x1b[0m", "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!");
    console.log("\nRun the following command to deploy your stack:\n");
    console.log("  pnpm install && pnpm run deploy\n");
  });

program
  .command("deploy")
  .description("Deploy the labeler to Cloudflare Workers")
  .action(async () => {
    try {
      const devVars = await fs.readFile(".dev.vars", "utf8");
      
      const getVar = (name: string) => {
        const match = devVars.match(new RegExp(`${name}="([^"]+)"`));
        return match ? match[1] : null;
      };

      const secrets = {
        LABELER_SIGNING_KEY: getVar("LABELER_SIGNING_KEY"),
        PASSWORD_HASH: getVar("PASSWORD_HASH"),
        JWT_SECRET: getVar("JWT_SECRET"),
        PDS_SIGNING_KEY: getVar("PDS_SIGNING_KEY"),
      };

      if (!secrets.LABELER_SIGNING_KEY || !secrets.PASSWORD_HASH) {
        throw new Error("Required secrets not found in .dev.vars. Run setup first.");
      }
      
      console.log("Starting integrated deployment...");
      
      // Set all secrets
      for (const [key, value] of Object.entries(secrets)) {
        if (!value) continue;
        console.log(`  → Setting secret: ${key}...`);
        try {
          execSync(`echo "${value}" | npx wrangler secret put ${key}`, { stdio: "inherit" });
        } catch (e) {
          console.warn(`  ⚠ Failed to set ${key}. It might already exist.`);
        }
      }

      // Deploy
      console.log("\nDeploying unified worker...");
      try {
        execSync("npx wrangler deploy", { stdio: "inherit" });
        console.log("\nDeployment complete! Your PDS + Labeler stack is now live.");
      } catch (e) {
        console.error("\n✘ Deployment failed.");
      }
    } catch (e: any) {
      console.error(`Deployment failed: ${e.message}`);
    }
  });

program.parse();
