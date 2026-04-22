#!/bin/bash
# Hook script for Claude Code → Oficina Pixelart integration
# Called by Claude Code hooks on agent lifecycle events
#
# Usage: notify-office.sh <event> [agent-id] [extra-json]
# Events: agent:start, agent:complete, agent:error, agent:progress, tool:use
#
# Environment variables from Claude Code hooks:
#   CLAUDE_TOOL_NAME - name of the tool being used
#   CLAUDE_TOOL_INPUT - JSON input to the tool
#   CLAUDE_TOOL_OUTPUT - JSON output from the tool (postToolUse only)
#   CLAUDE_PROJECT_DIR - project directory

OFFICE_URL="http://127.0.0.1:4800"
EVENT="${1:-tool:use}"

# Extract agent info from tool input/output if available
AGENT_ID="${2:-unknown}"
PROJECT_PATH="${CLAUDE_PROJECT_DIR:-$(pwd)}"

# Try to extract agent description from CLAUDE_TOOL_INPUT
if [ -n "$CLAUDE_TOOL_INPUT" ] && [ "$CLAUDE_TOOL_NAME" = "Agent" ]; then
  # Extract subagent_type or description from the JSON input
  AGENT_ID=$(echo "$CLAUDE_TOOL_INPUT" | python3 -c "
import sys, json
try:
    d = json.load(sys.stdin)
    print(d.get('subagent_type', d.get('description', 'unknown')))
except: print('unknown')
" 2>/dev/null || echo "unknown")
fi

# Send notification (fire and forget, don't block Claude Code)
curl -s -X POST "${OFFICE_URL}/api/hooks/agent-event" \
  -H 'Content-Type: application/json' \
  -d "{
    \"event\": \"${EVENT}\",
    \"agentId\": \"${AGENT_ID}\",
    \"projectPath\": \"${PROJECT_PATH}\",
    \"payload\": {
      \"toolName\": \"${CLAUDE_TOOL_NAME:-}\",
      \"timestamp\": \"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"
    }
  }" > /dev/null 2>&1 &

exit 0
