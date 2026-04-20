#!/usr/bin/env node
import { Command } from "commander";
import * as p from "@clack/prompts";
import { isCancel } from "@clack/prompts";
import color from "picocolors";
import * as fs from "node:fs/promises";
import { execSync } from "node:child_process";
import * as ui8 from "uint8arrays";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { getMultibasePublicKey } from "./core/crypto.js";

// @ts-ignore
import WRANGLER_JSONC_TEMPLATE from "./templates/wrangler.jsonc.template";
// @ts-ignore
import PACKAGE_JSON_TEMPLATE_STR from "./templates/package.json.template";
// @ts-ignore
import WORKER_TEMPLATE from "./templates/worker.ts.template";

declare const APP_VERSION: string;

function cancel(message = "Operation cancelled.") {
    p.cancel(message);
    process.exit(0);
}

const program = new Command();

program
  .name("rito-labeler")
  .description("CLI to manage and deploy your Cloudflare Labeler")
  .version(APP_VERSION);

program
  .command("setup")
  .description("Initialize or switch labeler configuration mode")
  .action(async () => {
    // Safety check: Don't run setup in the monorepo root
    const isRoot = await fs.access("pnpm-workspace.yaml").then(() => true).catch(() => false);
    if (isRoot) {
        p.log.error(color.red("You are in the project root. Please create a new directory for your deployment or move into an existing one before running setup."));
        process.exit(1);
    }

    p.intro(`${color.bgCyan(color.black(` Rito Labeler v${APP_VERSION} Setup `))}`);

    // 1. Detect existing configuration
    const wranglerFile = await fs.access("wrangler.jsonc").then(() => "wrangler.jsonc").catch(() => 
        fs.access("wrangler.json").then(() => "wrangler.json").catch(() => null)
    );
    
    let existingConfig: any = {};
    if (wranglerFile) {
        try {
            const content = await fs.readFile(wranglerFile, "utf8");
            // Basic regex extraction to avoid complex JSONC parsing
            existingConfig.did = content.match(/"LABELER_DID":\s*"([^"]+)"/)?.[1];
            existingConfig.domain = content.match(/"pattern":\s*"([^"]+)"/)?.[1];
            existingConfig.isIntegrated = content.includes("AccountDurableObject");
            p.note(
                `Current Mode: ${existingConfig.isIntegrated ? color.blue('Integrated') : color.green('Standalone')}\n` +
                `Domain: ${existingConfig.domain || 'Not set'}\n` +
                `DID: ${existingConfig.did || 'Not set'}`,
                "Existing configuration detected"
            );
        } catch (e) {}
    }

    // 2. Choose Mode
    const modeRes = await p.select({
        message: "Choose your deployment mode:",
        options: [
            { label: "Integrated (PDS + Labeler)", value: "integrated", hint: "All-in-one stack, great for private use" },
            { label: "Standalone (Labeler Only)", value: "standalone", hint: "Use with an existing Bluesky account/PDS" }
        ],
        initialValue: existingConfig.isIntegrated ? "integrated" : "standalone"
    });

    if (isCancel(modeRes)) cancel();
    const mode = modeRes as string;
    const isIntegrated = mode === "integrated";

    // 3. Confirm transition
    if (wranglerFile && isIntegrated !== existingConfig.isIntegrated) {
        const confirm = await p.confirm({
            message: `Switch to ${isIntegrated ? 'Integrated' : 'Standalone'} mode? This will rewrite configuration files.`,
            initialValue: true
        });
        if (isCancel(confirm) || !confirm) cancel();
    }

    // 4. Gather Info
    let domain = "";
    let labelerDid = "";
    let pdsPassword = "";

    if (isIntegrated) {
        const info = await p.group({
            domain: () => p.text({
                message: "Labeler Account Domain (e.g. labeler.your.domain):",
                initialValue: existingConfig.domain,
                placeholder: "labeler.example.com",
                validate: (v) => (v && v.includes(".")) ? undefined : "Invalid domain"
            }),
            password: () => p.password({
                message: "Set Account Password (for logging in to apps):",
                validate: (v) => (v && v.length >= 8) ? undefined : "Password must be at least 8 characters"
            })
        });
        if (isCancel(info)) cancel();
        domain = info.domain as string;
        labelerDid = `did:web:${domain}`;
        pdsPassword = info.password as string;
    } else {
        const handleRes = await p.text({
            message: "Your Bluesky Handle (e.g. alice.bsky.social):",
            placeholder: "alice.bsky.social",
            validate: (v) => v ? undefined : "Handle is required"
        });
        if (isCancel(handleRes)) cancel();
        const handle = handleRes as string;

        const domainRes = await p.text({
            message: "Deployment Domain (where your worker will live):",
            initialValue: existingConfig.domain,
            placeholder: "labeler.example.com",
            validate: (v) => (v && v.includes(".")) ? undefined : "Invalid domain"
        });
        if (isCancel(domainRes)) cancel();
        domain = domainRes as string;

        const rs = p.spinner();
        rs.start(`Resolving DID for ${color.cyan(handle)}...`);
        try {
            const { resolvePdsFromIdentifier } = await import("./scripts/util.js");
            const resolved = await resolvePdsFromIdentifier(handle);
            labelerDid = resolved.did;
            rs.stop(`Resolved DID: ${color.dim(labelerDid)}`);
        } catch (e) {
            rs.stop(color.red("Failed to resolve handle. Please check the handle name."), 1);
            cancel("Identity resolution failed.");
        }
    }

    // New Step: Confirm Worker Name
    const subdomain = domain.split(".")[0] || "custom";
    const workerNameRes = await p.text({
        message: "Confirm Worker Name (this will be the name in Cloudflare):",
        initialValue: `my-labeler-${subdomain}`,
        validate: (v) => v.length > 0 ? undefined : "Name is required"
    });
    if (isCancel(workerNameRes)) cancel();
    const workerName = workerNameRes as string;

    const s = p.spinner();
    s.start(`Re-configuring project for ${mode} mode...`);

    await fs.mkdir("src", { recursive: true });

    let wranglerRaw = WRANGLER_JSONC_TEMPLATE;
    let packageRaw = PACKAGE_JSON_TEMPLATE_STR;
    let workerRaw = WORKER_TEMPLATE;

    let pdsPub = "";

    if (isIntegrated) {
        packageRaw = packageRaw.replace('"CIRRUS_DEPENDENCY_PLACEHOLDER": "latest"', '"@getcirrus/pds": "latest"');
        workerRaw = workerRaw.replace('/*MODE_IMPORT*/', 'import pds, { AccountDurableObject } from "@getcirrus/pds";\nimport { integrateLabeler, LabelerSubscribers } from "@rito-blue/labeler";');
        workerRaw = workerRaw.replace('/*MODE_EXPORT_DO*/', ', AccountDurableObject');
        workerRaw = workerRaw.replace('/*MODE_INIT*/', 'const stack = integrateLabeler(pds);');
        workerRaw = workerRaw.replace('/*MODE_DEFAULT*/', 'stack');
        
        wranglerRaw = wranglerRaw.replace('/*ACCOUNT_BINDING*/', '{\n\t\t\t\t"name": "ACCOUNT",\n\t\t\t\t"class_name": "AccountDurableObject"\n\t\t\t},');
        wranglerRaw = wranglerRaw.replace('/*ACCOUNT_CLASS*/', '"AccountDurableObject",');
        wranglerRaw = wranglerRaw.replace('/*R2_BUCKETS*/', '"r2_buckets": [\n\t\t{\n\t\t\t"binding": "BLOBS",\n\t\t\t"bucket_name": "pds-blobs"\n\t\t}\n\t],');
        wranglerRaw = wranglerRaw.replace('/*EXTRA_VARS*/', ',\n\t\t"PDS_HOSTNAME": "DOMAIN_PLACEHOLDER",\n\t\t"DID": "DID_PLACEHOLDER",\n\t\t"HANDLE": "HANDLE_PLACEHOLDER",\n\t\t"SIGNING_KEY_PUBLIC": "SIGNING_KEY_PUBLIC_PLACEHOLDER",\n\t\t"INITIAL_ACTIVE": "true"');
        
        // PDS Signing Key
        const pdsPriv = ui8.toString(crypto.randomBytes(32), "hex");
        pdsPub = getMultibasePublicKey(pdsPriv);

        if (pdsPassword) {
            const labelerPriv = ui8.toString(crypto.randomBytes(32), "hex");
            const hash = await bcrypt.hash(pdsPassword, 10);
            const secret = crypto.randomBytes(32).toString("base64url");
            const auth = crypto.randomBytes(32).toString("hex");
            const vars = [
                `SIGNING_KEY="${pdsPriv}"`,
                `LABELER_SIGNING_KEY="${labelerPriv}"`,
                `PASSWORD_HASH="${hash}"`,
                `JWT_SECRET="${secret}"`,
                `AUTH_TOKEN="${auth}"`
            ].join("\n");
            await fs.writeFile(".dev.vars", vars);
            p.log.info("→ Generated separate PDS and Labeler keys in .dev.vars");
        }
    } else {
        packageRaw = packageRaw.replace(',\n        "CIRRUS_DEPENDENCY_PLACEHOLDER": "latest"', '');
        workerRaw = workerRaw.replace('/*MODE_IMPORT*/', 'import { createLabeler, LabelerSubscribers } from "@rito-blue/labeler";');
        workerRaw = workerRaw.replace('/*MODE_EXPORT_DO*/', '');
        workerRaw = workerRaw.replace('/*MODE_INIT*/', 'const labeler = createLabeler();');
        workerRaw = workerRaw.replace('/*MODE_DEFAULT*/', 'labeler');

        wranglerRaw = wranglerRaw.replace('/*ACCOUNT_BINDING*/', '');
        wranglerRaw = wranglerRaw.replace('/*ACCOUNT_CLASS*/', '');
        wranglerRaw = wranglerRaw.replace('/*R2_BUCKETS*/', '');
        wranglerRaw = wranglerRaw.replace('/*EXTRA_VARS*/', '');

        const hasVars = await fs.access(".dev.vars").then(() => true).catch(() => false);
        if (!hasVars) {
            const priv = ui8.toString(crypto.randomBytes(32), "hex");
            await fs.writeFile(".dev.vars", `LABELER_SIGNING_KEY="${priv}"\n`);
        }
    }

    // FINAL VALUE REPLACEMENTS
    wranglerRaw = wranglerRaw.replace(/"name":\s*"rito-labeler"/, `"name": "${workerName}"`);
    wranglerRaw = wranglerRaw.replace(/DID_PLACEHOLDER/g, labelerDid);
    wranglerRaw = wranglerRaw.replace(/DOMAIN_PLACEHOLDER/g, domain);
    wranglerRaw = wranglerRaw.replace(/HANDLE_PLACEHOLDER/g, domain);
    if (pdsPub) {
        wranglerRaw = wranglerRaw.replace(/SIGNING_KEY_PUBLIC_PLACEHOLDER/g, pdsPub);
    }

    await fs.writeFile("package.json", packageRaw);
    await fs.writeFile("wrangler.jsonc", wranglerRaw);
    await fs.writeFile("src/index.ts", workerRaw);

    s.stop(`Project updated for ${color.bold(mode)} mode.`);
    
    let nextSteps = `Next steps:\n\n  1. ${color.cyan('pnpm install')}\n  2. Set your secrets (required for first deploy):\n`;
    if (isIntegrated) {
        nextSteps += `     ${color.dim('cat .dev.vars')} (to see your keys, then manually set them with:)\n`;
        nextSteps += `     ${color.dim('npx wrangler secret put LABELER_SIGNING_KEY')}\n`;
        nextSteps += `     ${color.dim('npx wrangler secret put SIGNING_KEY')}\n`;
        nextSteps += `     ${color.dim('npx wrangler secret put AUTH_TOKEN')}\n`;
        nextSteps += `     ... and others from .dev.vars\n`;
    } else {
        nextSteps += `     ${color.dim('npx wrangler secret put LABELER_SIGNING_KEY')}\n`;
    }
    nextSteps += `  3. ${color.cyan('pnpm run deploy')}`;

    p.outro(`${color.green('✔')} Setup complete!\n\n${nextSteps}`);
  });

program
  .command("deploy")
  .description("Deploy the labeler to Cloudflare Workers")
  .option("--setup-secrets", "Re-upload all secrets from .dev.vars before deploying", false)
  .action(async (options) => {
    p.intro(`${color.bgBlue(color.black(" Deployment "))}`);
    
    try {
      const devVars = await fs.readFile(".dev.vars", "utf8");
      const getVar = (name: string) => {
        const match = devVars.match(new RegExp(`${name}="([^"]+)"`));
        return match ? match[1] : null;
      };

      const secrets: Record<string, string | null> = {
        SIGNING_KEY: getVar("SIGNING_KEY"),
        LABELER_SIGNING_KEY: getVar("LABELER_SIGNING_KEY"),
        PASSWORD_HASH: getVar("PASSWORD_HASH"),
        JWT_SECRET: getVar("JWT_SECRET"),
        AUTH_TOKEN: getVar("AUTH_TOKEN"),
      };

      if (!secrets.LABELER_SIGNING_KEY) {
        throw new Error("LABELER_SIGNING_KEY not found in .dev.vars. Run setup first.");
      }
      
      if (options.setupSecrets) {
          p.log.step("Uploading secrets to Cloudflare...");
          for (const [key, value] of Object.entries(secrets)) {
            if (!value) continue;
            try {
              execSync(`npx wrangler secret put ${key}`, { input: value, stdio: ["pipe", "ignore", "ignore"] });
              p.log.success(`Secret ${color.dim(key)} uploaded.`);
            } catch (e) {
              p.log.warn(`Failed to set ${key}.`);
            }
          }
      } else {
          p.log.info(color.dim("Skipping secrets setup. Use --setup-secrets if this is your first deploy or if you changed the worker name."));
      }

      const s = p.spinner();
      s.start("Deploying to Cloudflare Workers...");
      try {
        // We don't use inherit here to capture errors better
        execSync("npx wrangler deploy", { stdio: ["ignore", "inherit", "pipe"] });
        s.stop("Deployment successful!");
      } catch (e: any) {
        const errorLog = e.stderr?.toString() || e.message || "";
        s.stop(color.red("Deployment failed."));
        
        if (errorLog.includes("Missing required environment variable")) {
            p.log.error(color.yellow("\nMissing Secrets detected!"));
            p.log.message("This usually happens on the first deploy to a new worker name.");
            p.log.message(`Please run: ${color.cyan('pnpm run deploy -- --setup-secrets')}`);
        } else {
            console.error(color.dim(errorLog));
        }
        process.exit(1);
      }
      
      p.outro(`${color.green('✔')} Your Rito Stack is live!`);
    } catch (e: any) {
      p.log.error(e.message);
      p.outro(color.red("Deployment aborted."));
    }
  });

program.parse();

async function resolvePdsFromIdentifier(identifier: string) {
    const { resolvePdsFromIdentifier: resolve } = await import("./scripts/util.js");
    return resolve(identifier);
}
