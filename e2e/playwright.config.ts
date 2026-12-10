import { defineConfig } from "@playwright/test";
import { createPlaywrightConfig } from "@cognotik/e2e-demo-kit";

export default defineConfig(
  createPlaywrightConfig({
    webgl: false,
    launchArgs: ["--autoplay-policy=no-user-gesture-required"],
  }),
);
