#!/usr/bin/env node
import { Command } from "commander";
import prompts from "prompts";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { execSync } from "node:child_process";
import * as ui8 from "uint8arrays";
import crypto from "node:crypto";
import { plcRequestToken, plcSetupLabeler } from "../scripts/plc.js";
import { declareLabeler } from "../scripts/declareLabeler.js";
import { resolvePdsFromIdentifier } from "../scripts/util.js";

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

    const initialResponse = await prompts([
      {
        type: "confirm",
        name: "isNew",
        message: "Is this a new labeler setup? (Registering for the first time)",
        initial: true
      }
    ]);
    if (initialResponse.isNew) {
      console.log("\nStarting Rito Labeler Registration...");
      
      // 1. Generate signing key
      console.log("Step 1: Generating signing key...");
      const privateKey = new Uint8Array(32);
      crypto.randomFillSync(privateKey);
      const privKeyHex = ui8.toString(privateKey, "hex");
      console.log("  → Signing key generated successfully.\n");

      const reg = await prompts([
        { type: "text", name: "identifier", message: "Account Identifier (handle or DID)" },
        { type: "password", name: "password", message: "Master Password" },
        { 
          type: "text", 
          name: "endpoint", 
          message: "Labeler Service Endpoint URL (e.g. https://labeler.yourname.com)",
          format: (val: string) => (val && !val.startsWith("http")) ? `https://${val}` : val
        }
      ]);

      if (!reg.identifier || !reg.password || !reg.endpoint) return;

      // Resolve PDS from handle/DID
      console.log("Step 2: Resolving PDS from identifier...");
      const resolved = await resolvePdsFromIdentifier(reg.identifier);
      console.log(`  → DID: ${resolved.did}`);
      console.log(`  → Handle: ${resolved.handle}`);
      console.log(`  → PDS: ${resolved.pds}`);
      (reg as any).pds = resolved.pds;

      const config = { 
        did: resolved.did,
        signingKey: privKeyHex,
        endpoint: reg.endpoint
      };

      // Save to files immediately
      console.log("Step 3: Saving initial configuration...");
      await fs.writeFile(".dev.vars", `LABELER_DID="${config.did}"\nSIGNING_KEY="${config.signingKey}"\n`);
      console.log("  → Configuration saved to .dev.vars");

      // Update wrangler config with DID and custom domain
      try {
        const domain = new URL(reg.endpoint).hostname;
        const wranglerFile = await fs.access("wrangler.jsonc").then(() => "wrangler.jsonc").catch(() => "wrangler.json");
        let wranglerRaw = await fs.readFile(wranglerFile, "utf8");
        
        if (wranglerRaw.includes("DID_PLACEHOLDER")) {
          wranglerRaw = wranglerRaw.replace("DID_PLACEHOLDER", config.did);
        }
        if (wranglerRaw.includes("DOMAIN_PLACEHOLDER")) {
          wranglerRaw = wranglerRaw.replace("DOMAIN_PLACEHOLDER", domain);
        }
        
        // Update Worker name based on subdomain
        const subdomain = domain.split(".")[0];
        if (subdomain && wranglerRaw.includes('"name": "rito-labeler"')) {
          wranglerRaw = wranglerRaw.replace('"name": "rito-labeler"', `"name": "rito-labeler-${subdomain}"`);
          console.log(`  → Updated Worker name to: rito-labeler-${subdomain}`);
        }
        
        await fs.writeFile(wranglerFile, wranglerRaw);
        console.log(`  → Updated ${wranglerFile} with DID and custom domain: ${domain}`);
      } catch (e) {
        // Ignore if endpoint is invalid or wrangler config missing
      }

      console.log("Step 4: Requesting PLC token to your email...");
      await plcRequestToken(reg);
      
      const tokenRes = await prompts({
        type: "text",
        name: "plcToken",
        message: "Enter the PLC token received via email:"
      });

      console.log("Step 5: Setting up labeler identity on network...");
      const plcResult = await plcSetupLabeler({ ...reg, plcToken: tokenRes.plcToken, privateKey });
      if (!plcResult) return;
      console.log("  → Identity setup successful.");

      console.log("Step 6: Declaring initial labeler service record...");
      await declareLabeler(reg, []); // Empty labels for now
      console.log("  → Service declaration successful.");
      
      console.log("\nSetup complete!");
      console.log("\x1b[31m%s\x1b[0m", "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!");
      console.log("\x1b[31m%s\x1b[0m", "  IMPORTANT SECURITY WARNING:");
      console.log("\x1b[31m%s\x1b[0m", "  The .dev.vars file contains your PRIVATE SIGNING KEY.");
      console.log("\x1b[31m%s\x1b[0m", "  - NEVER commit this file to Git.");
      console.log("\x1b[31m%s\x1b[0m", "  - NEVER share its content with anyone.");
      console.log("\x1b[31m%s\x1b[0m", "  - BACK UP this file safely (e.g. in a Password Manager).");
      console.log("\x1b[31m%s\x1b[0m", "  If you lose it, you will lose control over your labeler!");
      console.log("\x1b[31m%s\x1b[0m", "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!");

      console.log("\nRun the following command to deploy:\n");
      console.log("  pnpm install && pnpm run deploy\n");
      return;
    }

    // Manual / Existing setup
    const response = await prompts([
      {
        type: "text",
        name: "identifier",
        message: "Enter the DID or handle of your labeler account:",
        validate: (value: string) => (value.startsWith("did:") || value.includes(".")) || "Must be a valid DID or handle"
      },
      {
        type: "password",
        name: "privateKey",
        message: "Enter your signing private key (hex):"
      }
    ]);

    if (!response.identifier || !response.privateKey) return;

    // Resolve DID if a handle was provided
    let did = response.identifier;
    if (!did.startsWith("did:")) {
      console.log(`Resolving DID for ${did}...`);
      const resolved = await resolvePdsFromIdentifier(did);
      did = resolved.did;
      console.log(`  → Resolved to: ${did}`);
    }

    const devVars = `LABELER_DID="${did}"\nSIGNING_KEY="${response.privateKey}"\n`;
    await fs.writeFile(".dev.vars", devVars);
    
    console.log("\nConfiguration saved to .dev.vars.");
    console.log("\x1b[31mWarning: Keep .dev.vars safe and never share it!\x1b[0m");
  });

program
  .command("deploy")
  .description("Deploy the labeler to Cloudflare Workers")
  .action(async () => {
    try {
      const devVars = await fs.readFile(".dev.vars", "utf8");
      const signingKeyMatch = devVars.match(/SIGNING_KEY="([^"]+)"/);
      const signingKey = signingKeyMatch ? signingKeyMatch[1] : null;

      if (!signingKey) {
        throw new Error("SIGNING_KEY not found in .dev.vars");
      }
      
      console.log("Starting deployment...");
      
      // For simplicity, we assume they have the DO configured in wrangler.jsonc
      // DO-SQLite handles its own schema in the constructor

      // 2. Set Secrets (SIGNING_KEY is the only secret we need)
      console.log("Setting secrets on Cloudflare...");
      try {
        execSync(`echo "${signingKey}" | npx wrangler secret put SIGNING_KEY`, { stdio: "inherit" });
      } catch (e) {
        console.warn("  ⚠ Failed to set SIGNING_KEY secret. It might already exist or you might not have permission.");
      }
      

      // 3. Deploy
      console.log("Deploying worker...");
      try {
        execSync("npx wrangler deploy", { stdio: "inherit" });
        console.log("\nDeployment complete!");
      } catch (e) {
        console.error("\n✘ Deployment failed.");
        console.error("If you see 'Binding name already in use', you might have a conflict between 'vars' and 'secrets' on Cloudflare.");
        console.error("Try running: npx wrangler secret delete LABELER_DID");
      }
    } catch (e) {
      console.error("Deployment failed. Have you run 'setup' first?");
    }
  });

program.parse();
