import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, writeFileSync, rmSync } from "fs";
import { join } from "path";
import express from "express";
import request from "supertest";
import { createRoutes } from "../src/routes.js";
import { clearState } from "../src/state.js";

const TMP = join(import.meta.dirname, "__tmp_routes__");

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(createRoutes());
  return app;
}

beforeEach(() => {
  clearState();
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(join(TMP, ".claude", "agents"), { recursive: true });
  writeFileSync(
    join(TMP, ".claude", "agents", "test-runner.md"),
    "---\ndescription: Runs tests\n---\n",
  );
});

afterEach(() => {
  clearState();
  rmSync(TMP, { recursive: true, force: true });
});

describe("POST /api/connect", () => {
  it("connects to a valid project and returns agents", async () => {
    const res = await request(buildApp())
      .post("/api/connect")
      .send({ path: TMP })
      .expect(200);
    expect(res.body.projectName).toBeDefined();
    expect(res.body.agents).toHaveLength(1);
    expect(res.body.agents[0].id).toBe("test-runner");
  });

  it("returns 400 for non-existent path", async () => {
    await request(buildApp())
      .post("/api/connect")
      .send({ path: "/nonexistent/path" })
      .expect(400);
  });

  it("returns empty agents for project with no agents dir", async () => {
    rmSync(join(TMP, ".claude"), { recursive: true, force: true });
    const res = await request(buildApp())
      .post("/api/connect")
      .send({ path: TMP })
      .expect(200);
    expect(res.body.agents).toEqual([]);
  });
});
