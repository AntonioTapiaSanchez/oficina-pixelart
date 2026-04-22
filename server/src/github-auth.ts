import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  chmodSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { execSync } from "node:child_process";

// --- Default paths ---

const OFICINA_DIR = join(homedir(), ".oficina-pixelart");

export const DEFAULT_KEYFILE = join(OFICINA_DIR, ".keyfile");
export const DEFAULT_ACCOUNTS_FILE = join(OFICINA_DIR, "github-accounts.json");

// --- Types ---

export interface AccountInfo {
  username: string;
  label: string;
  avatarUrl: string;
}

export interface StoredAccount extends AccountInfo {
  encryptedToken: string;
}

export interface LoadedAccount extends AccountInfo {
  token: string;
}

interface ProjectConfig {
  githubAccount?: string;
  [key: string]: unknown;
}

// --- Keyfile management ---

/**
 * Ensures a 32-byte key exists at the given path.
 * Creates it if missing (chmod 0o600). Returns the key as a Buffer.
 */
export function ensureKeyfile(keyPath: string = DEFAULT_KEYFILE): Buffer {
  const dir = dirname(keyPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  if (!existsSync(keyPath)) {
    const key = randomBytes(32);
    writeFileSync(keyPath, key);
    chmodSync(keyPath, 0o600);
    return key;
  }

  return readFileSync(keyPath);
}

// --- Encryption / Decryption ---

const CIPHER_PREFIX = "aes256gcm:";

/**
 * Encrypts a plain token using AES-256-GCM.
 * Returns: `aes256gcm:<iv_hex>:<ciphertext_hex>:<tag_hex>`
 */
export function encryptToken(token: string, key: Buffer): string {
  const iv = randomBytes(12); // 96-bit IV for GCM
  const cipher = createCipheriv("aes-256-gcm", key, iv);

  const encrypted = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
  ]);

  const tag = cipher.getAuthTag();

  return `${CIPHER_PREFIX}${iv.toString("hex")}:${encrypted.toString("hex")}:${tag.toString("hex")}`;
}

/**
 * Decrypts a token blob created by `encryptToken`.
 */
export function decryptToken(blob: string, key: Buffer): string {
  if (!blob.startsWith(CIPHER_PREFIX)) {
    throw new Error("Invalid encrypted token format");
  }

  const rest = blob.slice(CIPHER_PREFIX.length);
  const parts = rest.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted token format");
  }

  const [ivHex, ciphertextHex, tagHex] = parts;
  const iv = Buffer.from(ivHex, "hex");
  const ciphertext = Buffer.from(ciphertextHex, "hex");
  const tag = Buffer.from(tagHex, "hex");

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  return decrypted.toString("utf8");
}

// --- Account storage ---

function readAccountsFile(accountsPath: string): StoredAccount[] {
  if (!existsSync(accountsPath)) return [];
  try {
    const raw = readFileSync(accountsPath, "utf8");
    return JSON.parse(raw) as StoredAccount[];
  } catch {
    return [];
  }
}

function writeAccountsFile(accountsPath: string, accounts: StoredAccount[]): void {
  const dir = dirname(accountsPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(accountsPath, JSON.stringify(accounts, null, 2), "utf8");
}

/**
 * Saves (or upserts) an account. Token is encrypted before storage.
 */
export function saveAccount(
  accountsPath: string,
  key: Buffer,
  info: AccountInfo,
  plainToken: string
): void {
  const accounts = readAccountsFile(accountsPath);
  const encryptedToken = encryptToken(plainToken, key);

  const existing = accounts.findIndex((a) => a.username === info.username);
  const stored: StoredAccount = { ...info, encryptedToken };

  if (existing >= 0) {
    accounts[existing] = stored;
  } else {
    accounts.push(stored);
  }

  writeAccountsFile(accountsPath, accounts);
}

/**
 * Loads all accounts, decrypting tokens.
 */
export function loadAccounts(
  accountsPath: string,
  key: Buffer
): LoadedAccount[] {
  const accounts = readAccountsFile(accountsPath);
  return accounts.map((a) => {
    const { encryptedToken, ...info } = a;
    return { ...info, token: decryptToken(encryptedToken, key) };
  });
}

/**
 * Removes an account by username.
 */
export function removeAccount(accountsPath: string, username: string): void {
  const accounts = readAccountsFile(accountsPath);
  const filtered = accounts.filter((a) => a.username !== username);
  writeAccountsFile(accountsPath, filtered);
}

// --- Per-project GitHub account config ---

function getProjectConfigPath(projectPath: string): string {
  return join(projectPath, ".claude", "oficina", "config.json");
}

function readProjectConfig(projectPath: string): ProjectConfig {
  const configPath = getProjectConfigPath(projectPath);
  if (!existsSync(configPath)) return {};
  try {
    const raw = readFileSync(configPath, "utf8");
    return JSON.parse(raw) as ProjectConfig;
  } catch {
    return {};
  }
}

function writeProjectConfig(projectPath: string, config: ProjectConfig): void {
  const configPath = getProjectConfigPath(projectPath);
  const dir = dirname(configPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(configPath, JSON.stringify(config, null, 2), "utf8");
}

/**
 * Returns the GitHub username associated with the project, or null if unset.
 */
export function getProjectGitHubAccount(projectPath: string): string | null {
  const config = readProjectConfig(projectPath);
  if (!config.githubAccount) return null;
  // Strip leading "@" if present
  return config.githubAccount.replace(/^@/, "");
}

/**
 * Associates a GitHub username with the project config.
 */
export function setProjectGitHubAccount(projectPath: string, username: string): void {
  const config = readProjectConfig(projectPath);
  config.githubAccount = `@${username.replace(/^@/, "")}`;
  writeProjectConfig(projectPath, config);
}

// --- Token resolution ---

/**
 * Resolves a GitHub token using the following priority:
 * 1. Stored account matching the project's configured GitHub account
 * 2. GITHUB_TOKEN environment variable
 * 3. `gh auth token` CLI output
 * 4. null
 */
export async function resolveToken(projectPath?: string): Promise<string | null> {
  // 1. Try stored account for project
  if (projectPath) {
    const username = getProjectGitHubAccount(projectPath);
    if (username) {
      try {
        const key = ensureKeyfile();
        const accounts = loadAccounts(DEFAULT_ACCOUNTS_FILE, key);
        const account = accounts.find((a) => a.username === username);
        if (account?.token) return account.token;
      } catch {
        // fall through
      }
    }
  }

  // 2. Environment variable
  if (process.env.GITHUB_TOKEN) {
    return process.env.GITHUB_TOKEN;
  }

  // 3. gh CLI
  try {
    const token = execSync("gh auth token", { encoding: "utf8" }).trim();
    if (token) return token;
  } catch {
    // gh not available or not authenticated
  }

  return null;
}
