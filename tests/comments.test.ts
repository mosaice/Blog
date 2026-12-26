// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  hasNextPage,
  mountIssueComments,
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

describe("mountIssueComments", () => {
  const createSection = (): HTMLElement => {
    const section = document.createElement("section");
    section.dataset.repo = "mosaice/Blog";
    section.dataset.owner = "mosaice";
    section.dataset.number = "83";
    section.dataset.url = "https://github.com/mosaice/Blog/issues/83";
    section.dataset.lang = "zh-CN";

    const count = document.createElement("span");
    count.dataset.commentsCount = "";

    const loadBtn = document.createElement("button");
    loadBtn.type = "button";
    loadBtn.dataset.commentsLoad = "";
    loadBtn.textContent = "Load comments";

    const loadingBar = document.createElement("div");
    loadingBar.dataset.commentsLoading = "";
    loadingBar.hidden = true;
    loadingBar.style.display = "none";

    const status = document.createElement("p");
    status.dataset.commentsStatus = "";
    status.hidden = true;
    status.style.display = "none";

    const list = document.createElement("ol");
    list.dataset.commentsList = "";
    list.hidden = true;
    list.style.display = "none";

    const moreWrap = document.createElement("div");
    moreWrap.dataset.commentsMoreWrap = "";
    moreWrap.hidden = true;
    moreWrap.style.display = "none";

    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.dataset.commentsMore = "";
    moreWrap.appendChild(moreBtn);

    section.append(count, loadBtn, loadingBar, status, list, moreWrap);
    return section;
  };

  const flush = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  it("does not fetch until clicked and handles empty comment list", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify([]), { status: 200 }));
    const section = createSection();
    mountIssueComments(section, fetchMock);

    expect(fetchMock).not.toHaveBeenCalled();

    const loadBtn = section.querySelector<HTMLButtonElement>(
      "[data-comments-load]",
    )!;
    loadBtn.click();
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(loadBtn.hidden).toBe(true);
    expect(loadBtn.style.display).toBe("none");
    expect(
      section.querySelector<HTMLElement>("[data-comments-loading]")!.hidden,
    ).toBe(true);
    expect(
      section.querySelector<HTMLElement>("[data-comments-count]")!.textContent,
    ).toBe("0");
    expect(
      section.querySelector<HTMLElement>("[data-comments-status]")!.textContent,
    ).toBe("No comments yet.");
  });

  it("renders comments, hides load button, and updates count", async () => {
    const comment: IssueComment = {
      id: 1,
      html_url: "https://github.com/mosaice/Blog/issues/83#issuecomment-1",
      created_at: "2026-12-19T00:00:00Z",
      body_html: "<p>Hello world</p>",
      user: {
        login: "mosaice",
        avatar_url: "https://avatars.githubusercontent.com/u/16646893?v=4",
        html_url: "https://github.com/mosaice",
      },
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify([comment]), {
        status: 200,
        headers: {
          link: '<https://api.github.com/repos/mosaice/Blog/issues/83/comments?page=2>; rel="next"',
        },
      }),
    );
    const section = createSection();
    mountIssueComments(section, fetchMock);

    const loadBtn = section.querySelector<HTMLButtonElement>(
      "[data-comments-load]",
    )!;
    loadBtn.click();
    await flush();

    expect(loadBtn.hidden).toBe(true);
    expect(loadBtn.style.display).toBe("none");
    expect(
      section.querySelector<HTMLElement>("[data-comments-loading]")!.hidden,
    ).toBe(true);
    expect(
      section.querySelector<HTMLElement>("[data-comments-status]")!.hidden,
    ).toBe(true);
    const list = section.querySelector<HTMLElement>("[data-comments-list]")!;
    expect(list.hidden).toBe(false);
    expect(list.querySelectorAll("li")).toHaveLength(1);
    expect(
      section.querySelector<HTMLElement>("[data-comments-count]")!.textContent,
    ).toBe("1+");
    expect(
      section.querySelector<HTMLElement>("[data-comments-more-wrap]")!.hidden,
    ).toBe(false);
  });

  it("shows rate limit message with issue link and retry button on 403", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("rate limited", { status: 403 }));
    const section = createSection();
    mountIssueComments(section, fetchMock);

    const loadBtn = section.querySelector<HTMLButtonElement>(
      "[data-comments-load]",
    )!;
    loadBtn.click();
    await flush();

    expect(
      section.querySelector<HTMLElement>("[data-comments-loading]")!.hidden,
    ).toBe(true);
    expect(loadBtn.hidden).toBe(false);
    expect(loadBtn.disabled).toBe(false);
    expect(loadBtn.textContent).toBe("Retry");
    const status = section.querySelector<HTMLElement>(
      "[data-comments-status]",
    )!;
    expect(status.hidden).toBe(false);
    expect(status.textContent).toContain("rate limit");
    expect(status.querySelector("a")?.getAttribute("href")).toBe(
      "https://github.com/mosaice/Blog/issues/83",
    );
  });
});
