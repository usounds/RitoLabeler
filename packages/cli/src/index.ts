#!/usr/bin/env node
import { Command } from "commander";
import * as p from "@clack/prompts";
import { isCancel } from "@clack/prompts";
import color from "picocolors";
import * as fs from "node:fs/promises";
import { execSync } from "node:child_process";
import * as ui8 from "uint8arrays";
import crypto from "node:crypto";
import path from "node:path";
import bcrypt from "bcryptjs";
import { getMultibasePublicKey } from "../../core/src/crypto.js";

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
  .name("cli")
  .description("CLI to manage and deploy your Cloudflare Labeler")
  .version(APP_VERSION)
  .argument("[command]", "Command to run (setup, deploy, account, apply)");

program.action((cmd) => main(cmd));

const main = async (cmd?: string) => {
    let isProjectDir = false;
    try {
        const wrangler = await fs.readFile("wrangler.jsonc", "utf8");
        const pkg = await fs.readFile("package.json", "utf8").catch(() => "");
        // Check if it's a Rito Labeler project (contains LABELER_DID and not the monorepo itself)
        isProjectDir = wrangler.includes("LABELER_DID") && !pkg.includes("rito-labeler-monorepo");
    } catch (e) {}

    if (!isProjectDir) {
        // --- NEW SETUP FLOW ---
        p.intro(`${color.bgCyan(color.black(` New Labeler Setup `))}`);

        const handle = await p.text({
            message: "Labeler Handle (e.g. labeler.bsky.social):",
            placeholder: "labeler.bsky.social",
            validate: (v) => v ? undefined : "Handle is required"
        });
        if (isCancel(handle)) cancel();

        const rs = p.spinner();
        rs.start("Resolving account identity...");
        let did = "";
        let pds = "";
        try {
            const resolved = await resolvePdsFromIdentifier(handle as string);
            did = resolved.did;
            pds = resolved.pds;
            rs.stop(`Resolved: ${color.cyan(did)} on ${color.dim(pds)}`);
        } catch (e) {
            rs.stop(color.red("Failed to resolve account."));
            cancel();
        }

        const domain = await p.text({
            message: "Labeler Endpoint Domain (e.g. labeler.example.com):",
            placeholder: "labeler.example.com",
            validate: (v) => (v && v.includes(".")) ? undefined : "Invalid domain"
        });
        if (isCancel(domain)) cancel();

        const password = await p.password({
            message: "Master Password:",
            validate: (v) => v ? undefined : "Password is required"
        });
        if (isCancel(password)) cancel();

        const projectDir = await p.text({
            message: "Project directory name (to be created on this PC):",
            initialValue: (domain as string).split(".")[0],
            validate: (v) => v ? undefined : "Directory name is required"
        });
        if (isCancel(projectDir)) cancel();

        const s = p.spinner();
        s.start("Generating project files...");
        const projectRoot = path.join(process.cwd(), projectDir as string);
        await fs.mkdir(path.join(projectRoot, "src"), { recursive: true });

        const priv = ui8.toString(crypto.randomBytes(32), "hex");
        const workerName = `labeler-${(domain as string).split(".")[0]}`;
        
        let wranglerRaw = WRANGLER_JSONC_TEMPLATE
            .replace(/"name":\s*"rito-labeler"/, `"name": "${workerName}"`)
            .replace(/DID_PLACEHOLDER/g, did)
            .replace(/DOMAIN_PLACEHOLDER/g, domain as string);

        await fs.writeFile(path.join(projectRoot, ".dev.vars"), `LABELER_DID="${did}"\nLABELER_SIGNING_KEY="${priv}"\n`);
        await fs.writeFile(path.join(projectRoot, "package.json"), PACKAGE_JSON_TEMPLATE_STR.replace(/NAME_PLACEHOLDER/g, workerName));
        await fs.writeFile(path.join(projectRoot, "wrangler.jsonc"), wranglerRaw);
        await fs.writeFile(path.join(projectRoot, "src/index.ts"), WORKER_TEMPLATE);
        s.stop("Project files created!");

        p.log.step("Files created successfully.");

        // Proceed to account configuration automatically since we have the password
        process.chdir(projectRoot);
        await performAccountConfig({ identifier: handle, password, did, pds });

        const next = `Next steps:\n\n  1. ${color.cyan(`cd ${projectDir as string}`)}\n  2. ${color.cyan('pnpm install')}\n  3. ${color.cyan('pnpm run deploy')} (To go live!)`;
        p.outro(`${color.green('✔')} Setup complete!\n\n${next}`);

    } else {
        // --- MANAGEMENT FLOW ---
        if (cmd === "deploy") {
            await runDeploy();
            return;
        }
        if (cmd === "account") {
            await runAccountUpdate();
            return;
        }
        if (cmd === "apply") {
            await runApply();
            return;
        }

        const wrangler = await fs.readFile("wrangler.jsonc", "utf8");
        const workerName = wrangler.match(/"name":\s*"([^"]+)"/)?.[1] || "unknown";

        p.intro(`${color.bgCyan(color.black(` Labeler Management: ${workerName} `))}`);
        p.log.info(`Directory: ${color.dim(process.cwd())}`);
        const action = await p.select({
            message: "What would you like to do?",
            options: [
                { label: "Deploy to Cloudflare", value: "deploy", hint: "Syncs secrets and deploys worker" },
                { label: "Verify Signatures", value: "check", hint: "Check labels from your endpoint" },
                { label: "Update Account Configuration", value: "account", hint: "Update PLC/Service record" },
                { label: "Exit", value: "exit" }
            ]
        });

        if (isCancel(action) || action === "exit") cancel();

        switch (action) {
            case "deploy": await runDeploy(); break;
            case "check": await runCheck(); break;
            case "account": await runAccountUpdate(); break;
        }
    }
};

async function performAccountConfig(credentials: any) {
    try {
        const ts = p.spinner();
        ts.start("Requesting PLC token (Check your email)...");
        const { plcRequestToken } = await import("./scripts/plc.js");
        await plcRequestToken(credentials);
        ts.stop("Token requested!");
        
        const token = await p.text({
          message: "Enter the PLC token from your email:",
          validate: (v) => v ? undefined : "Required"
        });
        if (isCancel(token)) return;

        const us = p.spinner();
        us.start("Updating identity on PLC...");
        const { plcSetupLabeler } = await import("./scripts/plc.js");
        
        const devVars = await fs.readFile(".dev.vars", "utf8");
        const signingKey = devVars.match(/LABELER_SIGNING_KEY="([^"]+)"/)?.[1];

        if (signingKey) {
            p.log.info(`Signing Public Key: ${color.cyan(getMultibasePublicKey(signingKey))}`);
        }
        
        const wrangler = await fs.readFile("wrangler.jsonc", "utf8");
        const domain = wrangler.match(/"pattern":\s*"([^"]+)"/)?.[1] || "";
        const endpoint = domain.startsWith("http") ? domain : `https://${domain}`;

        await plcSetupLabeler({
            ...credentials,
            plcToken: token as string,
            endpoint,
            privateKey: signingKey,
            overwriteExistingKey: true
        });
        us.stop("Identity updated on PLC!");

        const ds = p.spinner();
        ds.start("Declaring service on Bluesky...");
        const { declareLabeler } = await import("./scripts/declareLabeler.js");
        await declareLabeler(credentials, [], true);
        ds.stop("Service declared on Bluesky!");

        p.log.success(`${color.green("✔")} Account configuration successful.`);
    } catch (e: any) {
        p.log.error(`Configuration failed: ${e.message}`);
    }
}

async function runAccountUpdate() {
    p.intro(`${color.bgCyan(color.black(` Account Configuration `))}`);
    
    // Try to pre-fill
    let initialIdentifier = "";
    try {
        const wrangler = await fs.readFile("wrangler.jsonc", "utf8");
        initialIdentifier = wrangler.match(/"LABELER_DID":\s*"([^"]+)"/)?.[1] || "";
    } catch (e) {}

    const handle = await p.text({
      message: "Labeler Handle or DID:",
      initialValue: initialIdentifier,
      validate: (v) => v ? undefined : "Required"
    });
    if (isCancel(handle)) return;

    const password = await p.password({
      message: "Master Password:",
      validate: (v) => v ? undefined : "Required"
    });
    if (isCancel(password)) return;

    const rs = p.spinner();
    rs.start("Resolving...");
    const resolved = await resolvePdsFromIdentifier(handle as string);
    rs.stop(`Resolved: ${color.cyan(resolved.did)}`);

    await performAccountConfig({ identifier: handle, password, did: resolved.did, pds: resolved.pds });
}

async function runApply() {
    try {
      const devVars = await fs.readFile(".dev.vars", "utf8");
      const secrets: { [key: string]: string } = {};
      devVars.split("\n").forEach(line => {
        const m = line.match(/^([A-Z_]+)=["']?([^"']+)["']?$/);
        if (m) secrets[m[1]] = m[2];
      });

      if (Object.keys(secrets).length === 0) return;

      const s = p.spinner();
      s.start("Syncing secrets to Cloudflare...");
      let count = 0;
      for (const [key, value] of Object.entries(secrets)) {
        try {
            execSync(`npx wrangler secret put ${key}`, { input: value, stdio: ["pipe", "ignore", "ignore"] });
            count++;
        } catch (e) {}
      }
      s.stop(`Synced ${count} secrets.`);
    } catch (e) {}
}

async function runDeploy() {
    p.intro(`${color.bgBlue(color.black(` Deployment `))}`);
    await runApply(); // Always sync secrets before deploy
    
    const s = p.spinner();
    s.start("Deploying to Cloudflare Workers...");
    try {
      execSync("npx wrangler deploy", { stdio: ["ignore", "inherit", "pipe"] });
      s.stop("Deployment successful!");
      p.outro(`${color.green("✔")} Your labeler is live!`);
    } catch (e: any) {
      s.stop(color.red("Deployment failed."));
      p.log.error(e.stderr?.toString() || e.message);
    }
}

async function runCheck() {
    p.intro(`${color.bgYellow(color.black(` Signature Verification `))}`);
    const s = p.spinner();
    try {
        const wrangler = await fs.readFile("wrangler.jsonc", "utf8");
        const did = wrangler.match(/"LABELER_DID":\s*"([^"]+)"/)?.[1];
        const domain = wrangler.match(/"pattern":\s*"([^"]+)"/)?.[1];
        
        if (!did || !domain) {
            p.log.error("Could not find LABELER_DID or pattern in wrangler.jsonc");
            return;
        }

        const endpoint = domain.startsWith("http") ? domain : `https://${domain}`;
        s.start(`Fetching labels from ${endpoint}...`);
        
        const res = await fetch(`${endpoint}/xrpc/com.atproto.label.queryLabels?sources=${did}&limit=5`);
        if (!res.ok) throw new Error(`Endpoint returned ${res.status}`);
        const data = await res.json() as any;
        const labels = data.labels || [];
        
        if (labels.length === 0) {
            s.stop("No labels found on endpoint.");
            p.log.warn("Tip: Emit a label from Ozone or your admin dashboard first.");
            return;
        }

        s.message(`Found ${labels.length} labels. Resolving PLC public key...`);
        const { resolveDidToKeyMaterial } = await import("../../core/src/crypto.js");
        const { keyBytes } = await resolveDidToKeyMaterial(did, true);
        
        s.message("Verifying signatures...");
        const { verifyLabelSignature } = await import("../../core/src/labels.js");
        
        let validCount = 0;
        for (const label of labels) {
            if (verifyLabelSignature(label, keyBytes)) {
                validCount++;
            }
        }

        s.stop(`Checked ${labels.length} labels.`);
        if (validCount === labels.length) {
            p.log.success(`${color.green("✔")} All ${labels.length} signatures are VALID against PLC key.`);
        } else {
            p.log.error(`${color.red("✖")} ${labels.length - validCount} out of ${labels.length} signatures are INVALID.`);
            p.log.info("This usually means the LABELER_SIGNING_KEY used to sign labels does not match the key registered on PLC.");
        }

        // Also compare with local key if possible
        try {
            const devVars = await fs.readFile(".dev.vars", "utf8");
            const localKey = devVars.match(/LABELER_SIGNING_KEY="([^"]+)"/)?.[1];
            if (localKey) {
                const { getMultibasePublicKey } = await import("../../core/src/crypto.js");
                const { formatDidKey } = await import("../../core/src/crypto.js");
                const plcKeyMb = await import("../../core/src/crypto.js").then(m => m.getMultibasePublicKey(ui8.toString(keyBytes, "hex")));
                const localKeyMb = getMultibasePublicKey(localKey);
                
                if (plcKeyMb !== localKeyMb) {
                    p.log.warn(`${color.yellow("⚠")} Key Mismatch Detected:`);
                    p.log.info(`  PLC Registered Key: ${plcKeyMb}`);
                    p.log.info(`  Local Signing Key:  ${localKeyMb}`);
                    p.log.info("Run 'Update Account Configuration' to sync your keys.");
                }
            }
        } catch (e) {}

    } catch (e: any) {
        s.stop("Verification failed.");
        p.log.error(e.message);
    }
}

program.action(main);

program.parse();

async function resolvePdsFromIdentifier(identifier: string) {
    const { resolvePdsFromIdentifier: resolve } = await import("./scripts/util.js");
    return resolve(identifier);
}
