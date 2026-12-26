// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  hasNextPage,
  renderCommentItem,
  safeHttpUrl,
  sanitizeHtmlToFragment,
  type IssueComment,
} from "../src/lib/comment-dom";

describe("hasNextPage", () => {
  it("detects rel=next in GitHub Link headers", () => {
    expect(hasNextPage(null)).toBe(false);
    expect(
      hasNextPage(
        '<https://api.github.com/repos/a/b/issues/1/comments?page=1>; rel="prev"',
      ),
    ).toBe(false);
    expect(
      hasNextPage(
        '<https://api.github.com/repos/a/b/issues/1/comments?page=2>; rel="next", <https://api.github.com/repos/a/b/issues/1/comments?page=3>; rel="last"',
      ),
    ).toBe(true);
  });
});

describe("safeHttpUrl", () => {
  it("allows http/https and rejects unsafe protocols", () => {
    expect(safeHttpUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(safeHttpUrl("http://example.com/a")).toBe("http://example.com/a");
    expect(safeHttpUrl("http://example.com/a", true)).toBeNull();
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });
});

describe("sanitizeHtmlToFragment", () => {
  it("keeps safe GFM elements and strips active content", () => {
    const html = `
      <p>Hello <a href="https://example.com" onclick="evil()">link</a></p>
      <pre><code>const x = 1;</code></pre>
      <blockquote><p>quote</p></blockquote>
      <ul><li>item</li></ul>
      <table><thead><tr><th colspan="2">H</th></tr></thead><tbody><tr><td>D</td></tr></tbody></table>
      <img src="https://example.com/a.png" alt="pic" onerror="evil()">
      <img src="data:image/svg+xml,<svg/>" alt="bad">
      <a href="javascript:alert(1)">bad link</a>
      <script>alert(1)</script>
      <iframe src="https://evil.example"></iframe>
      <svg onload="alert(1)"></svg>
    `;
    const container = document.createElement("div");
    container.appendChild(sanitizeHtmlToFragment(html, document));

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector("svg")).toBeNull();

    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute("href")).toBe("https://example.com/");
    expect(links[0].getAttribute("target")).toBe("_blank");
    expect(links[0].getAttribute("rel")).toBe("noopener noreferrer");
    expect(links[0].getAttribute("onclick")).toBeNull();
    expect(links[1].getAttribute("href")).toBeNull();

    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("src")).toBe("https://example.com/a.png");
    expect(imgs[0].getAttribute("loading")).toBe("lazy");
    expect(imgs[0].getAttribute("onerror")).toBeNull();

    expect(container.querySelector("pre code")?.textContent).toBe(
      "const x = 1;",
    );
    expect(container.querySelector("th")?.getAttribute("colspan")).toBe("2");
  });
});

describe("renderCommentItem", () => {
  const baseComment: IssueComment = {
    id: 42,
    html_url: "https://github.com/mosaice/Blog/issues/91#issuecomment-42",
    created_at: "2026-12-26T00:00:00Z",
    body_html: "<p>Nice post!</p>",
    user: {
      login: "mosaice",
      avatar_url: "https://avatars.githubusercontent.com/u/16646893?v=4",
      html_url: "https://github.com/mosaice",
    },
  };

  it("renders owner badge and sanitized body", () => {
    const li = renderCommentItem(
      baseComment,
      { repoOwner: "mosaice", language: "zh-CN" },
      document,
    );
    expect(li.textContent).toContain("mosaice");
    expect(li.textContent).toContain("Author");
    expect(li.textContent).toContain("Nice post!");
    expect(li.querySelector("img")?.getAttribute("src")).toBe(
      "https://avatars.githubusercontent.com/u/16646893?v=4",
    );
  });

  it("falls back to ghost when user is null and plain body when body_html is missing", () => {
    const li = renderCommentItem(
      {
        ...baseComment,
        user: null,
        body_html: null,
        body: "Plain text comment",
      },
      { repoOwner: "mosaice", language: "en" },
      document,
    );
    expect(li.textContent).toContain("ghost");
    expect(li.textContent).not.toContain("Author");
    expect(li.textContent).toContain("Plain text comment");
  });
});
