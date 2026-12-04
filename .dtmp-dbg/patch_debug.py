import re,pathlib
p=pathlib.Path('deploy/worker/git-admin.js')
s=p.read_bytes().decode('utf-8')
start=s.index('async function githubCommitSections(')
end=s.index('async function liveContent(')
old=s[start:end]
new='''async function githubCommitSections(env, changed, role, token) {
  const authToken = token || await resolveToken(env);
  if (!authToken || !env.GITHUB_REPO || !changed.length) return null;
  const repoPath = `repos/${encodeURIComponent(env.GITHUB_REPO.split("/")[0])}/${encodeURIComponent(env.GITHUB_REPO.split("/")[1] || "")}`;
  const branch = env.GITHUB_BRANCH || "main";
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${authToken}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "LikeGirl-Worker",
    "Content-Type": "application/json",
  };
  let fail = null;
  const call = async (path, method, body) => {
    let upstream;
    try {
      upstream = await fetch(`${API}/${repoPath}${path}`, {
        method,
        headers,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch (error) { fail = `${method} ${path} threw ${error && error.message}`; return null; }
    if (!upstream.ok) {
      let detail = "";
      try { detail = (await upstream.text()).slice(0, 240); } catch {}
      fail = `${method} ${path} -> ${upstream.status} ${detail}`;
      return null;
    }
    try { return await upstream.json(); } catch { fail = `${method} ${path} -> invalid json`; return null; }
  };
  const head = await call(`/git/ref/heads/${encodeURIComponent(branch)}`, "GET");
  if (!head || !head.object || !head.object.sha) return { error: fail || "missing ref" };
  const parent = head.object.sha;
  const parentCommit = await call(`/git/commits/${parent}`, "GET");
  if (!parentCommit || !parentCommit.tree || !parentCommit.tree.sha) return { error: fail || "missing parent commit" };
  const tree = [];
  for (const section of changed) {
    const bytes = new TextEncoder().encode(JSON.stringify(section.value, null, 2) + "\\n");
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const blob = await call("/git/blobs", "POST", { content: btoa(binary), encoding: "base64" });
    if (!blob || !blob.sha) return { error: fail || "blob failed" };
    tree.push({ path: SECTION_FILE(section.key), mode: "100644", type: "blob", sha: blob.sha });
  }
  const newTree = await call("/git/trees", "POST", { base_tree: parentCommit.tree.sha, tree });
  if (!newTree || !newTree.sha) return { error: fail || "tree failed" };
  const message = `Update ${changed.map((item) => item.key).join(", ")} (${role})`;
  const newCommit = await call("/git/commits", "POST", { message, tree: newTree.sha, parents: [parent] });
  if (!newCommit || !newCommit.sha) return { error: fail || "commit failed" };
  const updated = await call(`/git/refs/heads/${encodeURIComponent(branch)}`, "PATCH", { sha: newCommit.sha, force: false });
  if (!updated) return { error: fail || "ref update failed" };
  return { commitSha: newCommit.sha, sections: changed.map((item) => item.key) };
}

'''
s=s[:start]+new+s[end:]
# handler: use batch.commitSha and surface batch.error
s=s.replace('''      let committed = false;
      if (changed.length) {
        const batch = await githubCommitSections(env, changed, auth.role);
        if (batch) {''','''      let committed = false;
      let batchError = null;
      if (changed.length) {
        const batch = await githubCommitSections(env, changed, auth.role);
        if (batch && batch.commitSha) {''')
s=s.replace('''        } else {
          // 批量提交失败时回退到逐文件 Contents API，保证 GitHub 备份不丢。''','''        } else {
          if (batch && batch.error) batchError = batch.error;
          // 批量提交失败时回退到逐文件 Contents API，保证 GitHub 备份不丢。''')
s=s.replace('''    return json({ ok: true, sha: nextSha, githubSynced, sections: sectionResults, content: body.content, role: auth.role });''','''    return json({ ok: true, sha: nextSha, githubSynced, batchError, sections: sectionResults, content: body.content, role: auth.role });''')
p.write_bytes(s.encode('utf-8'))
print('patched', len(s))
