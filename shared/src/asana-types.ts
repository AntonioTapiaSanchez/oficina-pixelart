export interface AsanaData {
  user: { name: string; gid: string };
  tasks: AsanaTask[];
  teamSummary: Array<{ name: string; total: number; overdue: number }>;
  updatedAt: number;
}

export interface AsanaTask {
  gid: string;
  name: string;
  project: string;
  section: string;
  assignee: string;
  assigneeGid: string;
  dueOn: string | null;
  urgency: "overdue" | "this_week" | "on_time" | "no_date";
  notes?: string;
  subtasks?: AsanaTask[];
}

export interface AsanaAttachment {
  gid: string;
  name: string;
  downloadUrl: string;
  viewUrl: string;
  resourceType: string; // e.g. "image/png", "application/pdf"
  isImage: boolean;
}

export interface AsanaTaskDetail {
  gid: string;
  notes: string;
  subtasks: AsanaTask[];
  comments: Array<{ gid: string; text: string; createdBy: string; createdAt: string }>;
  attachments?: AsanaAttachment[];
  loadedAt: number;
}
