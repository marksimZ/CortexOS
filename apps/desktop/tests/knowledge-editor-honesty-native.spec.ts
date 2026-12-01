import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import type { KnowledgeDetail, KnowledgeNode } from "../src/knowledge-types";
import type { ContextManifest } from "../src/studio";
import { createWorkspace, launchNative, nativeInvoke } from "./native";

test("knowledge editor close guard distinguishes local unsubmitted draft from immediate effective save", async ({}, info) => {
  test.setTimeout(90_000);
  const fixture = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/version") res.end('{"version":"knowledge-honesty-fixture"}');
    else if (req.url === "/api/show") res.end('{"details":{"format":"gguf"}}');
    else if (req.url === "/api/tags") res.end('{"models":[{"name":"qwen3:4b-instruct","size":1}]}');
    else res.end("{}");
  });
  await new Promise<void>((done) => fixture.listen(0, "127.0.0.1", done));
  const address = fixture.address();
  if (!address || typeof address === "string") throw Error("fixture address unavailable");

  const app = await launchNative(info, { endpoint: `http://127.0.0.1:${address.port}` });
  try {
    const { page } = app;
    const skipNaming = page.getByRole("button", { name: "暂不起名", exact: true });
    await skipNaming.waitFor({ state: "visible", timeout: 4000 }).catch(() => {});
    if (await skipNaming.isVisible()) {
      await skipNaming.click();
      await expect(skipNaming).not.toBeVisible();
    }

    await createWorkspace(page, "知识编辑器一致性验收");
    const workspaceId = await page.getByLabel("当前工作区", { exact: true }).inputValue();

    await page.getByRole("link", { name: "知识", exact: true }).click();
    await page.getByRole("button", { name: "新建知识", exact: true }).click();

    let editor = page.getByRole("dialog", { name: "新建知识", exact: true });
    await expect(editor).toBeVisible();
    await expect(editor.getByText("保存后直接生效并纳入对话检索")).toBeVisible();
    await expect(editor.getByRole("button", { name: "保存并生效", exact: true })).toBeVisible();

    await editor.getByLabel("标题", { exact: true }).fill("深空推进器冷却阈值");
    await editor.getByLabel("正文", { exact: true }).fill("深空推进器液氢回路工作温度上限为 42K。");

    await editor.getByRole("button", { name: "关闭知识编辑", exact: true }).click();
    const guard = page.getByRole("dialog", { name: "保留未保存的修改？", exact: true });
    await expect(guard).toBeVisible();
    await expect(guard).not.toContainText("待确认草稿");
    await expect(guard.getByRole("button", { name: "保存草稿", exact: true })).toHaveCount(0);
    await expect(guard).toContainText("「保留本机草稿」仅把未提交内容留在编辑器缓存，不入库、不参与检索");
    await expect(guard.getByRole("button", { name: "保留本机草稿", exact: true })).toBeVisible();
    await expect(guard.getByRole("button", { name: "保存并生效", exact: true })).toBeVisible();

    await page.screenshot({ path: info.outputPath("knowledge-leave-guard-honest.png"), animations: "disabled" });

    // 1. Clicking 保留本机草稿 keeps draft in localStorage only (not in SQLite, not in retrieval)
    await guard.getByRole("button", { name: "保留本机草稿", exact: true }).click();
    await expect(editor).not.toBeVisible();

    const afterLocalDraft = await nativeInvoke<KnowledgeNode[]>(page, "list_knowledge", { workspaceId });
    expect(afterLocalDraft).toHaveLength(0);

    const previewBeforeSave = await nativeInvoke<ContextManifest>(page, "preview_context", {
      workspaceId,
      conversationId: null,
      content: "深空推进器液氢回路工作温度上限是多少？",
      contextSelection: [],
      knowledgeScope: null,
      useGraph: false,
    });
    expect(previewBeforeSave.knowledgeRefs ?? []).toHaveLength(0);

    // 2. Reopen editor -> cached local draft is restored; then close and click 保存并生效 in guard
    await page.getByRole("button", { name: "新建知识", exact: true }).click();
    editor = page.getByRole("dialog", { name: "新建知识", exact: true });
    await expect(editor.getByLabel("标题", { exact: true })).toHaveValue("深空推进器冷却阈值");
    await expect(editor.getByLabel("正文", { exact: true })).toHaveValue("深空推进器液氢回路工作温度上限为 42K。");

    await editor.getByRole("button", { name: "关闭知识编辑", exact: true }).click();
    await expect(guard).toBeVisible();
    await guard.getByRole("button", { name: "保存并生效", exact: true }).click();

    await expect(editor).not.toBeVisible();
    await expect(page.getByText("知识已保存并生效")).toBeVisible();

    const savedNodes = await nativeInvoke<KnowledgeNode[]>(page, "list_knowledge", { workspaceId });
    expect(savedNodes).toHaveLength(1);
    expect(savedNodes[0].effectiveVersion).toBe(1);

    const savedDetail = await nativeInvoke<KnowledgeDetail>(page, "get_knowledge", {
      workspaceId,
      nodeId: savedNodes[0].id,
    });
    expect(savedDetail.node.effectiveVersion).toBe(1);
    expect(savedDetail.versions[0].approvedAt).toBeTruthy();

    const previewAfterSave = await nativeInvoke<ContextManifest>(page, "preview_context", {
      workspaceId,
      conversationId: null,
      content: "深空推进器液氢回路工作温度上限是多少？",
      contextSelection: [],
      knowledgeScope: null,
      useGraph: false,
    });
    expect((previewAfterSave.knowledgeRefs ?? []).length).toBeGreaterThan(0);

    // 3. Reopening existing knowledge shows 编辑知识 instead of 修改知识草稿
    await page.getByRole("button", { name: "编辑内容", exact: true }).click();
    const editExisting = page.getByRole("dialog", { name: "编辑知识", exact: true });
    await expect(editExisting).toBeVisible();
    await editExisting.getByRole("button", { name: "取消", exact: true }).click();
    await expect(editExisting).not.toBeVisible();
  } finally {
    await app.stop();
    fixture.closeAllConnections();
    fixture.close();
  }
});
