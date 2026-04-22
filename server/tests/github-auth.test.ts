import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, rmSync, existsSync } from "fs";
import { join } from "path";
import { encryptToken, decryptToken, ensureKeyfile, saveAccount, loadAccounts, removeAccount, getProjectGitHubAccount, setProjectGitHubAccount } from "../src/github-auth.js";

const TMP = join(__dirname, "__tmp_gh_auth__");

beforeEach(() => {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
});
afterEach(() => rmSync(TMP, { recursive: true, force: true }));

describe("keyfile", () => {
  it("creates keyfile if missing", () => {
    const keyPath = join(TMP, ".keyfile");
    const key = ensureKeyfile(keyPath);
    expect(key).toHaveLength(32);
    expect(existsSync(keyPath)).toBe(true);
  });

  it("reads existing keyfile", () => {
    const keyPath = join(TMP, ".keyfile");
    const key1 = ensureKeyfile(keyPath);
    const key2 = ensureKeyfile(keyPath);
    expect(key1).toEqual(key2);
  });
});

describe("token encryption", () => {
  it("encrypts and decrypts a token", () => {
    const keyPath = join(TMP, ".keyfile");
    const key = ensureKeyfile(keyPath);
    const token = "ghp_abc123def456";
    const encrypted = encryptToken(token, key);
    expect(encrypted).toMatch(/^aes256gcm:/);
    expect(encrypted).not.toContain(token);
    const decrypted = decryptToken(encrypted, key);
    expect(decrypted).toBe(token);
  });
});

describe("account storage", () => {
  it("saves and loads accounts", () => {
    const accountsPath = join(TMP, "accounts.json");
    const keyPath = join(TMP, ".keyfile");
    const key = ensureKeyfile(keyPath);
    saveAccount(accountsPath, key, {
      username: "testuser",
      label: "personal",
      avatarUrl: "https://example.com/avatar.png",
    }, "ghp_testtoken123");
    const accounts = loadAccounts(accountsPath, key);
    expect(accounts).toHaveLength(1);
    expect(accounts[0].username).toBe("testuser");
    expect(accounts[0].token).toBe("ghp_testtoken123");
  });

  it("removes an account", () => {
    const accountsPath = join(TMP, "accounts.json");
    const keyPath = join(TMP, ".keyfile");
    const key = ensureKeyfile(keyPath);
    saveAccount(accountsPath, key, { username: "user1", label: "a", avatarUrl: "" }, "tok1");
    saveAccount(accountsPath, key, { username: "user2", label: "b", avatarUrl: "" }, "tok2");
    removeAccount(accountsPath, "user1");
    const accounts = loadAccounts(accountsPath, key);
    expect(accounts).toHaveLength(1);
    expect(accounts[0].username).toBe("user2");
  });
});

describe("per-project config", () => {
  it("sets and gets project GitHub account", () => {
    const projectPath = join(TMP, "my-project");
    mkdirSync(projectPath, { recursive: true });
    expect(getProjectGitHubAccount(projectPath)).toBeNull();
    setProjectGitHubAccount(projectPath, "danielsantiago");
    expect(getProjectGitHubAccount(projectPath)).toBe("danielsantiago");
  });
});
