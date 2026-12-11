import * as vscode from "vscode";
import * as path from "node:path";
import { execFile } from "node:child_process";

// Narrow, read-only subset of the built-in vscode.git API (API version 1).
interface GitRepository {
  rootUri: vscode.Uri;
  state: { HEAD?: { commit?: string }; indexChanges: GitFileChange[]; workingTreeChanges: GitFileChange[]; untrackedChanges?: GitFileChange[]; onDidChange: vscode.Event<void> };
  show(ref: string, file: string): Promise<string>;
}
interface GitFileChange { uri: vscode.Uri; originalUri: vscode.Uri; status: number }
interface GitAPI {
  git: { path: string };
  repositories: GitRepository[];
  getRepository(uri: vscode.Uri): GitRepository | null;
  openRepository?(root: vscode.Uri): Promise<GitRepository | null>;
  onDidOpenRepository: vscode.Event<GitRepository>;
  onDidCloseRepository: vscode.Event<GitRepository>;
}

const samePath = (a: string, b: string) => {
  const normalize = (value: string) => path.resolve(value).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? normalize(a).toLowerCase() === normalize(b).toLowerCase() : normalize(a) === normalize(b);
};

// The working tree that owns the file. A linked worktree nested in the main
// repository (for example .claude/worktrees/<name>) is its own repository.
function workingTreeRoot(git: string, file: string): Promise<string | undefined> {
  return new Promise(resolve => {
    execFile(git, ["rev-parse", "--show-toplevel"], { cwd: path.dirname(file), timeout: 5000, windowsHide: true },
      (error, stdout) => resolve(error ? undefined : stdout.trim() || undefined));
  });
}

export async function watchGitBaseline(uri: vscode.Uri, changed: (text: string | null) => void): Promise<vscode.Disposable> {
  const extension = vscode.extensions.getExtension<{ getAPI(version: number): GitAPI }>("vscode.git");
  if (!extension || uri.scheme !== "file") { changed(null); return new vscode.Disposable(() => {}); }
  let disposed = false, generation = 0, timer: ReturnType<typeof setTimeout> | undefined;
  const subscriptions: vscode.Disposable[] = [];
  let repositorySub: vscode.Disposable | undefined, attached: GitRepository | null | undefined;
  const api = (await extension.activate()).getAPI(1);
  const root = await workingTreeRoot(api.git.path || "git", uri.fsPath);
  // Without a known root, keep the Git extension's own lookup.
  const repositoryFor = (): GitRepository | null => {
    if (!root) return api.getRepository(uri);
    const found = api.getRepository(uri);
    if (found && samePath(found.rootUri.fsPath, root)) return found;
    return api.repositories.find(repository => samePath(repository.rootUri.fsPath, root)) ?? null;
  };
  let last: string | null | undefined;
  const emit = (value: string | null) => { if (!disposed && value !== last) { last = value; changed(value); } };
  const refresh = async () => {
    const request = ++generation, repository = repositoryFor();
    // The owning repository is still opening. Keep the current markers rather
    // than clearing them and drawing them again a moment later.
    if (!repository) { if (!root || last === undefined) emit(null); return; }
    try {
      let text: string;
      try { text = await repository.show("HEAD", uri.fsPath); }
      catch {
        const changes = [...repository.state.indexChanges, ...repository.state.workingTreeChanges, ...(repository.state.untrackedChanges || [])];
        const change = changes.find(item => item.uri.toString() === uri.toString());
        // INDEX_RENAMED: compare the old committed path, not a fictitious new file.
        if (change?.status === 3) text = await repository.show("HEAD", change.originalUri.fsPath);
        else if (change && [1, 4, 7, 9].includes(change.status)) text = "";
        else { if (request === generation) emit(null); return; }
      }
      if (request === generation) emit(text);
    } catch { if (request === generation) emit(null); }
  };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => { void refresh(); }, 200); };
  const attach = () => {
    const repository = repositoryFor();
    if (repository === attached && repositorySub) return;
    repositorySub?.dispose();
    attached = repository;
    repositorySub = repository?.state.onDidChange(schedule);
    schedule();
  };
  subscriptions.push(api.onDidOpenRepository(attach), api.onDidCloseRepository(attach));
  if (root && !repositoryFor() && api.openRepository) {
    try { await api.openRepository(vscode.Uri.file(root)); } catch { /* The file stays without markers. */ }
  }
  attach(); await refresh();
  return new vscode.Disposable(() => { disposed = true; generation++; clearTimeout(timer); repositorySub?.dispose(); subscriptions.forEach(item => item.dispose()); });
}
