import { describe, it, expect } from "vitest";
import { resolveVariables, resolveRequestVariables } from "../src/postman-env.js";

describe("postman-env", () => {
  it("resolves simple variables", () => {
    const result = resolveVariables("{{base_url}}/users", { base_url: "https://api.example.com" });
    expect(result).toBe("https://api.example.com/users");
  });

  it("resolves multiple variables", () => {
    const result = resolveVariables("{{base_url}}/users/{{user_id}}", {
      base_url: "https://api.example.com", user_id: "123",
    });
    expect(result).toBe("https://api.example.com/users/123");
  });

  it("leaves unresolved variables as-is", () => {
    const result = resolveVariables("{{base_url}}/{{unknown}}", { base_url: "https://api.example.com" });
    expect(result).toBe("https://api.example.com/{{unknown}}");
  });

  it("local overrides take precedence", () => {
    const result = resolveVariables("{{token}}", { token: "postman-token" }, { token: "local-token" });
    expect(result).toBe("local-token");
  });

  it("resolves full request variables", () => {
    const result = resolveRequestVariables(
      { url: "{{base}}/api", headers: { Authorization: "Bearer {{token}}" }, body: '{"id": "{{id}}"}' },
      { base: "https://ex.com", token: "abc", id: "42" },
    );
    expect(result.url).toBe("https://ex.com/api");
    expect(result.headers.Authorization).toBe("Bearer abc");
    expect(result.body).toBe('{"id": "42"}');
  });

  it("handles null body", () => {
    const result = resolveRequestVariables(
      { url: "{{base}}/api", headers: {}, body: null },
      { base: "https://ex.com" },
    );
    expect(result.body).toBeNull();
  });
});
