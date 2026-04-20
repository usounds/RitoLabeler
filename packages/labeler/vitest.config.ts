import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
	test: {
		environment: "node",
		include: ["src/**/*.test.ts"],
        globals: true,
        setupFiles: ["./scratch/vitest-setup.ts"],
		coverage: {
			provider: "v8",
			include: ["src/**/*.ts"],
			exclude: ["src/**/*.test.ts", "src/cli/**", "src/scripts/**", "scratch/**"],
		},
		alias: {
			"cloudflare:workers": path.resolve(__dirname, "./scratch/workers-mock.ts"),
		},
	},
});
