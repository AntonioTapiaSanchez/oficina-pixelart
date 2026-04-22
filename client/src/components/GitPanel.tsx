import { useState } from "react";
import { GitHubAuth } from "./GitHubAuth";
import { StagingPanel } from "./StagingPanel";
import { BranchManager } from "./BranchManager";
import { CommitHistory } from "./CommitHistory";
import { PullRequests } from "./PullRequests";
import { IssuesPanel } from "./IssuesPanel";
import "./rpg-chat.css";

type GitTab = "estado" | "branches" | "historial" | "prs" | "issues";

interface GitPanelProps {
  onAnalyzePR?: (prNumber: number, prTitle: string) => void;
  onAnalyzeIssue?: (issueNumber: number, issueTitle: string) => void;
}

export function GitPanel({ onAnalyzePR, onAnalyzeIssue }: GitPanelProps = {}) {
  const [gitTab, setGitTab] = useState<GitTab>("estado");

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      {/* Auth header */}
      <GitHubAuth />

      {/* Local tabs row */}
      <div style={subTabBarStyle}>
        {(["estado", "branches", "historial"] as GitTab[]).map((t) => (
          <button
            key={t}
            onClick={() => setGitTab(t)}
            style={subTabStyle(gitTab === t)}
          >
            {t === "estado" ? "Estado" : t === "branches" ? "Branches" : "Historial"}
          </button>
        ))}
      </div>

      {/* GitHub tabs row */}
      <div style={subTabBarStyle}>
        {(["prs", "issues"] as GitTab[]).map((t) => (
          <button
            key={t}
            onClick={() => setGitTab(t)}
            style={subTabStyle(gitTab === t)}
          >
            {t === "prs" ? "PRs" : "Issues"}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {gitTab === "estado" && (
        <div style={{ flex: 1, overflowY: "auto" }}>
          <StagingPanel onResolveWithAI={(file) => {
            if (onAnalyzePR) onAnalyzePR(-1, `Resolve conflict in ${file}`);
          }} />
        </div>
      )}

      {gitTab === "branches" && (
        <div style={{ flex: 1, overflowY: "auto" }}>
          <BranchManager />
        </div>
      )}

      {gitTab === "historial" && (
        <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column" }}>
          <CommitHistory />
        </div>
      )}

      {gitTab === "prs" && (
        <div style={{ flex: 1, overflowY: "auto" }}>
          <PullRequests onAnalyze={onAnalyzePR} />
        </div>
      )}

      {gitTab === "issues" && (
        <div style={{ flex: 1, overflowY: "auto" }}>
          <IssuesPanel onAnalyze={onAnalyzeIssue} />
        </div>
      )}
    </div>
  );
}

function subTabStyle(active: boolean): React.CSSProperties {
  return {
    background: active ? "rgba(0,0,0,0.3)" : "none",
    border: "none",
    borderBottom: active ? "2px solid var(--color-accent)" : "2px solid transparent",
    color: active ? "var(--color-text-primary)" : "var(--color-text-secondary)",
    fontSize: "var(--font-size-sm)",
    padding: "6px 14px",
    cursor: "pointer",
    transition: "all 0.1s",
  };
}

const subTabBarStyle: React.CSSProperties = {
  display: "flex",
  gap: 0,
  borderBottom: "1px solid rgba(255,255,255,0.1)",
  marginBottom: 6,
};
