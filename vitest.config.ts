import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
	test: {
		environment: "node",
		include: ["src/**/*.test.ts"],
		coverage: {
			provider: "v8",
			include: ["src/**/*.ts"],
			exclude: ["src/**/*.test.ts", "src/cli/**", "src/scripts/**"],
		},
		alias: {
			"cloudflare:workers": path.resolve(__dirname, "./scratch/workers-mock.ts"),
		},
	},
});
