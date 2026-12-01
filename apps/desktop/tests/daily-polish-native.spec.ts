import { expect, test } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { createWorkspace, launchNative } from "./native";

test("daily polish: @mention mount, regenerate answer, markdown export, conversation pin, and delete knowledge", async ({}, info) => {
  test.setTimeout(120_000);
  let seq = 0;
  const chatBodies: string[] = [];
  const fixture = createServer((req, res) => {
    if (req.url === "/api/chat") {
      let raw = "";
      req.on("data", (chunk) => {
        raw += chunk.toString();
      });
      req.on("end", () => {
        chatBodies.push(raw);
        seq += 1;
        res.writeHead(200, { "content-type": "application/x-ndjson" });
        res.end(
          JSON.stringify({
            message: {
              role: "assistant",
              thinking: `第 ${seq} 次推理摘要`,
              content: `第 ${seq} 次回答：已确认结合星际推进安全规范输出结论 [资料1]。`,
            },
            done: true,
          }) + "\n",
        );
      });
      return;
    }
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/version") res.end('{"version":"daily-polish-fixture"}');
    else if (req.url === "/api/show") res.end('{"details":{"format":"gguf"}}');
    else if (req.url === "/api/tags") res.end('{"models":[{"name":"qwen3:4b-instruct","size":1}]}');
    else res.end("{}");
  });
  await new Promise<void>((done) => fixture.listen(0, "127.0.0.1", done));
  const address = fixture.address();
  if (!address || typeof address === "string") throw Error("fixture address unavailable");
  const exportDir = info.outputPath("exports");
  const app = await launchNative(info, {
    endpoint: "http://127.0.0.1:" + address.port,
    exportDirectory: exportDir,
  });
  try {
    const { page } = app;
    await expect(page.getByRole("button", { name: "新建工作区", exact: true })).toBeVisible();
    const skipNaming = page.getByRole("button", { name: "暂不起名", exact: true });
    await skipNaming.waitFor({ state: "visible", timeout: 2500 }).catch(() => {});
    if (await skipNaming.isVisible()) {
      await skipNaming.click();
      await expect(skipNaming).not.toBeVisible();
    }

    await createWorkspace(page, "日常打磨验收");

    // 1. Create an approved knowledge card
    await page.getByRole("link", { name: "知识", exact: true }).click();
    await page.getByRole("button", { name: "新建知识", exact: true }).click();
    const editorDialog = page.getByRole("dialog", { name: "新建知识" });
    await expect(editorDialog).toBeVisible();
    await editorDialog.getByLabel("标题").fill("星际推进安全规范");
    await editorDialog.getByLabel("正文").fill("核心冷却回路冗余阈值不得低于双通道 120%。");
    await editorDialog.getByRole("button", { name: "保存并生效", exact: true }).click();
    await expect(editorDialog).not.toBeVisible();
    await expect(page.getByRole("heading", { name: "星际推进安全规范" })).toBeVisible();

    // 2. Return to Chat and test @mention quick-mounting
    await page.getByRole("link", { name: "对话", exact: true }).click();
    const composer = page.getByRole("textbox", { name: "你的问题", exact: true });
    await composer.click();
    await composer.pressSequentially("请参考 @星际");
    const mentionList = page.getByRole("listbox", { name: "引用知识候选" });
    await expect(mentionList).toBeVisible();
    await expect(mentionList.getByRole("option", { name: /星际推进安全规范/ })).toBeVisible();
    await page.screenshot({ path: info.outputPath("composer-at-mention.png"), animations: "disabled" });

    // Press Enter to mount candidate (must NOT prematurely send message)
    await composer.press("Enter");
    await expect(mentionList).not.toBeVisible();
    await expect(composer).toHaveValue("请参考 ");
    await expect(page.getByText(/手动选择.*1\s*项|已选\s*1\s*项|1\s*条知识/)).toBeVisible();

    await composer.pressSequentially("给出巡检重点");
    await page.getByRole("button", { name: "发送消息", exact: true }).click();
    await expect(page.getByText(/第 1 次回答：已确认结合星际推进安全规范输出结论/)).toBeVisible();
    expect(chatBodies[0]).toContain("星际推进安全规范");

    // 3. Regenerate completed answer
    const regenButton = page.getByRole("button", { name: "重新生成", exact: true });
    await expect(regenButton).toBeVisible();
    await regenButton.click();
    await expect(page.getByText(/第 2 次回答：已确认结合星际推进安全规范输出结论/)).toBeVisible();
    expect(seq).toBe(2);

    // 4. Export conversation to Markdown
    const exportButton = page.getByRole("button", { name: "导出对话为 Markdown", exact: true });
    await expect(exportButton).toBeVisible();
    await exportButton.click();
    await expect
      .poll(() => {
        try {
          return readdirSync(exportDir).filter((name) => name.endsWith(".md")).length;
        } catch {
          return 0;
        }
      })
      .toBeGreaterThan(0);
    const mdFile = readdirSync(exportDir).find((name) => name.endsWith(".md"))!;
    const mdContent = readFileSync(join(exportDir, mdFile), "utf8");
    expect(mdContent).toContain("请参考 给出巡检重点");
    expect(mdContent).toContain("第 2 次回答：已确认结合星际推进安全规范输出结论");
    expect(mdContent).toContain("<details>");
    expect(mdContent).toContain("星际推进安全规范");

    // 5. Create a second conversation, then pin the first conversation to top
    await page.getByRole("button", { name: "新建对话", exact: true }).first().click();
    await expect(page.getByRole("article")).toHaveCount(0);
    await composer.fill("第二条常规对话");
    await page.getByRole("button", { name: "发送消息", exact: true }).click();
    await expect(page.getByText(/第 3 次回答/)).toBeVisible();

    const convItems = page.locator(".conversation-list .conversation-item");
    await expect(convItems).toHaveCount(2);
    // Before pinning, "第二条常规对话" is most recent (index 0)
    await expect(convItems.nth(0)).toContainText("第二条常规对话");
    await convItems.nth(1).click({ button: "right" });
    const contextMenu = page.getByRole("menu", { name: "会话操作菜单" });
    await expect(contextMenu).toBeVisible();
    await contextMenu.getByRole("menuitem", { name: "置顶会话" }).click();

    // After pinning, the first conversation moves to index 0 and shows the pin icon
    await expect(convItems.nth(0)).toContainText("请参考");
    await expect(convItems.nth(0).locator(".conversation-pin-mark")).toBeVisible();
    await page.screenshot({ path: info.outputPath("chat-regenerate-and-pin.png"), animations: "disabled" });

    // 6. Navigate to Knowledge and delete the knowledge card cleanly
    await page.getByRole("link", { name: "知识", exact: true }).click();
    await page.locator(".knowledge-row", { hasText: "星际推进安全规范" }).click();
    const deleteBtn = page.getByRole("button", { name: "删除知识", exact: true });
    await expect(deleteBtn).toBeVisible();
    await deleteBtn.click();

    const deleteDialog = page.getByRole("dialog", { name: "删除这条知识？" });
    await expect(deleteDialog).toBeVisible();
    await page.screenshot({ path: info.outputPath("knowledge-delete-dialog.png"), animations: "disabled" });
    await deleteDialog.getByRole("button", { name: "确认删除", exact: true }).click();
    await expect(deleteDialog).not.toBeVisible();
    await expect(page.locator(".knowledge-row", { hasText: "星际推进安全规范" })).toHaveCount(0);
  } finally {
    await app.stop();
    fixture.closeAllConnections();
    fixture.close();
  }
});
