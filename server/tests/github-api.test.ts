import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, rmSync } from "fs";
import { join } from "path";
import { execSync } from "child_process";
import { getRepoInfo, parseGitHubUrl, parseLinkHeader } from "../src/github-api.js";

const TMP = join(__dirname, "__tmp_gh_api__");

beforeEach(() => {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
  execSync("git init", { cwd: TMP });
  execSync("git remote add origin https://github.com/testowner/testrepo.git", { cwd: TMP });
});
afterEach(() => rmSync(TMP, { recursive: true, force: true }));

describe("getRepoInfo", () => {
  it("parses owner/repo from HTTPS remote", () => {
    const info = getRepoInfo(TMP);
    expect(info).toEqual({ owner: "testowner", repo: "testrepo" });
  });
});

describe("parseGitHubUrl", () => {
  it("parses HTTPS URL", () => {
    expect(parseGitHubUrl("https://github.com/foo/bar.git")).toEqual({ owner: "foo", repo: "bar" });
  });
  it("parses SSH URL", () => {
    expect(parseGitHubUrl("git@github.com:foo/bar.git")).toEqual({ owner: "foo", repo: "bar" });
  });
  it("parses HTTPS URL without .git", () => {
    expect(parseGitHubUrl("https://github.com/foo/bar")).toEqual({ owner: "foo", repo: "bar" });
  });
});

describe("parseLinkHeader", () => {
  it("detects has_next from Link header", () => {
    const header = '<https://api.github.com/repos/foo/bar/pulls?page=2>; rel="next", <https://api.github.com/repos/foo/bar/pulls?page=5>; rel="last"';
    expect(parseLinkHeader(header)).toEqual({ hasNext: true });
  });
  it("returns false when no next", () => {
    expect(parseLinkHeader(null)).toEqual({ hasNext: false });
  });
  it("returns false for last page", () => {
    const header = '<https://api.github.com/repos/foo/bar/pulls?page=1>; rel="first", <https://api.github.com/repos/foo/bar/pulls?page=3>; rel="prev"';
    expect(parseLinkHeader(header)).toEqual({ hasNext: false });
  });
});
