import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  addNote,
  getNotes,
  deleteNote,
  addReminder,
  getReminders,
  resolveReminder,
  addPendingDecision,
  getPendingDecisions,
  resolveDecision,
  addList,
  getLists,
  updateList,
  deleteList,
  getWorkspaceSummary,
} from "../src/johnny-workspace.js";
import { rm } from "fs/promises";
import { join } from "path";

const TEST_DIR = join(import.meta.dirname, "../.test-workspace");

describe("johnny-workspace", () => {
  beforeEach(async () => {
    await rm(TEST_DIR, { recursive: true, force: true });
  });
  afterEach(async () => {
    await rm(TEST_DIR, { recursive: true, force: true });
  });

  describe("notes", () => {
    it("adds and reads a note", async () => {
      const id = await addNote({ text: "test note", space: "ops" }, TEST_DIR);
      const notes = await getNotes({ space: "ops" }, TEST_DIR);
      expect(notes).toHaveLength(1);
      expect(notes[0].text).toBe("test note");
      expect(notes[0].id).toBe(id);
    });

    it("separates ops and user notes", async () => {
      await addNote({ text: "ops note", space: "ops" }, TEST_DIR);
      await addNote({ text: "user note", space: "user" }, TEST_DIR);
      expect(await getNotes({ space: "ops" }, TEST_DIR)).toHaveLength(1);
      expect(await getNotes({ space: "user" }, TEST_DIR)).toHaveLength(1);
      expect(await getNotes({}, TEST_DIR)).toHaveLength(2);
    });

    it("deletes a note", async () => {
      const id = await addNote(
        { text: "to delete", space: "user" },
        TEST_DIR,
      );
      await deleteNote({ id }, TEST_DIR);
      expect(await getNotes({ space: "user" }, TEST_DIR)).toHaveLength(0);
    });
  });

  describe("reminders", () => {
    it("adds and reads a reminder", async () => {
      await addReminder(
        {
          text: "remind me",
          triggerAt: "2026-03-25T09:00:00Z",
          space: "user",
        },
        TEST_DIR,
      );
      const reminders = await getReminders({ activeOnly: true }, TEST_DIR);
      expect(reminders).toHaveLength(1);
      expect(reminders[0].text).toBe("remind me");
    });

    it("resolves a reminder", async () => {
      const id = await addReminder(
        { text: "done", triggerAt: "2026-03-25T09:00:00Z", space: "ops" },
        TEST_DIR,
      );
      await resolveReminder({ id }, TEST_DIR);
      const active = await getReminders({ activeOnly: true }, TEST_DIR);
      expect(active).toHaveLength(0);
    });
  });

  describe("decisions", () => {
    it("adds and resolves a decision", async () => {
      const id = await addPendingDecision(
        { text: "choose approach", context: "VPN impl" },
        TEST_DIR,
      );
      expect(await getPendingDecisions(TEST_DIR)).toHaveLength(1);
      await resolveDecision(
        { id, resolution: "middleware approach" },
        TEST_DIR,
      );
      expect(await getPendingDecisions(TEST_DIR)).toHaveLength(0);
    });
  });

  describe("lists", () => {
    it("adds and reads a list", async () => {
      const id = await addList(
        { title: "Deploy steps", items: ["build", "test", "push"] },
        TEST_DIR,
      );
      const lists = await getLists(TEST_DIR);
      expect(lists).toHaveLength(1);
      expect(lists[0].items).toHaveLength(3);
    });

    it("updates list items", async () => {
      const id = await addList(
        { title: "TODO", items: ["a", "b"] },
        TEST_DIR,
      );
      await updateList(
        {
          id,
          items: [
            { text: "a", done: true },
            { text: "b", done: false },
          ],
        },
        TEST_DIR,
      );
      const lists = await getLists(TEST_DIR);
      expect(lists[0].items[0].done).toBe(true);
    });

    it("deletes a list", async () => {
      const id = await addList({ title: "temp", items: ["x"] }, TEST_DIR);
      await deleteList({ id }, TEST_DIR);
      expect(await getLists(TEST_DIR)).toHaveLength(0);
    });
  });

  describe("workspace summary", () => {
    it("generates combined summary", async () => {
      await addNote({ text: "important", space: "ops" }, TEST_DIR);
      await addReminder(
        { text: "check", triggerAt: new Date().toISOString(), space: "user" },
        TEST_DIR,
      );
      await addPendingDecision({ text: "decide X" }, TEST_DIR);
      const summary = await getWorkspaceSummary(TEST_DIR);
      expect(summary).toContain("important");
      expect(summary).toContain("check");
      expect(summary).toContain("decide X");
    });

    it("returns (vacio) when empty", async () => {
      const summary = await getWorkspaceSummary(TEST_DIR);
      expect(summary).toBe("(vacio)");
    });
  });
});
