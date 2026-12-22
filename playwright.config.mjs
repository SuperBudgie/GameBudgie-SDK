import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  timeout: 30000,
  use: { headless: true },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chromium", use: { ...devices["Pixel 7"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
  webServer: [
    {
      command: "node dist/cli/gamebudgie.js dev examples/three-parking 4178",
      url: "http://127.0.0.1:4178",
      reuseExistingServer: false,
    },
    {
      command: "node dist/cli/gamebudgie.js dev examples/physics-car 4177",
      url: "http://127.0.0.1:4177",
      reuseExistingServer: false,
    },
    {
      command: "node dist/cli/gamebudgie.js dev examples/starfall 4179",
      url: "http://127.0.0.1:4179",
      reuseExistingServer: false,
    },
    {
      command: "node dist/cli/gamebudgie.js dev examples/relay 4176",
      url: "http://127.0.0.1:4176",
      reuseExistingServer: false,
    },
    {
      command: "node dist/cli/gamebudgie.js dev examples/orbit-match 4175",
      url: "http://127.0.0.1:4175",
      reuseExistingServer: false,
    },
    {
      command: "node dist/cli/gamebudgie.js dev templates/canvas 4173",
      url: "http://127.0.0.1:4173",
      reuseExistingServer: false,
    },
    {
      command: "node dist/cli/gamebudgie.js dev examples/camera-lab 4174",
      url: "http://127.0.0.1:4174",
      reuseExistingServer: false,
    },
  ],
});
