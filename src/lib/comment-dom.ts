export type IssueComment = {
  id: number;
  html_url: string;
  created_at: string;
  body?: string | null;
  body_html?: string | null;
  user: {
    login: string;
    avatar_url: string;
    html_url: string;
  } | null;
};

const PER_PAGE = 30;

const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "hr",
  "a",
  "strong",
  "b",
  "em",
  "i",
  "del",
  "s",
  "code",
  "pre",
  "blockquote",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "img",
  "details",
  "summary",
  "div",
  "span",
]);

const DROPPED_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "template",
  "noscript",
]);

export const hasNextPage = (linkHeader: string | null): boolean =>
  linkHeader !== null && /;\s*rel="next"/.test(linkHeader);

export const safeHttpUrl = (
  raw: string | null | undefined,
  httpsOnly = false,
): string | null => {
  if (!raw) {
    return null;
  }
  try {
    const parsed = new URL(raw);
    if (httpsOnly) {
      return parsed.protocol === "https:" ? parsed.href : null;
    }
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.href
      : null;
  } catch {
    return null;
  }
};

const appendSanitizedChildren = (
  source: Node,
  target: Node,
  doc: Document,
): void => {
  for (const child of Array.from(source.childNodes)) {
    if (child.nodeType === 3) {
      target.appendChild(doc.createTextNode(child.textContent ?? ""));
      continue;
    }
    if (child.nodeType !== 1) {
      continue;
    }
    const element = child as Element;
    const tag = element.tagName.toLowerCase();
    if (DROPPED_TAGS.has(tag)) {
      continue;
    }
    if (!ALLOWED_TAGS.has(tag)) {
      appendSanitizedChildren(element, target, doc);
      continue;
    }

    const clean = doc.createElement(tag);
    if (tag === "a") {
      const href = safeHttpUrl(element.getAttribute("href"), false);
      if (href !== null) {
        clean.setAttribute("href", href);
        clean.setAttribute("target", "_blank");
        clean.setAttribute("rel", "noopener noreferrer");
      }
    } else if (tag === "img") {
      const src = safeHttpUrl(element.getAttribute("src"), true);
      if (src === null) {
        continue;
      }
      clean.setAttribute("src", src);
      clean.setAttribute("alt", element.getAttribute("alt") ?? "");
      clean.setAttribute("loading", "lazy");
    } else if (tag === "th" || tag === "td") {
      for (const attr of ["colspan", "rowspan"] as const) {
        const value = element.getAttribute(attr);
        if (value !== null && /^[1-9]\d*$/.test(value)) {
          clean.setAttribute(attr, value);
        }
      }
    } else if (tag === "details" && element.hasAttribute("open")) {
      clean.setAttribute("open", "");
    }

    appendSanitizedChildren(element, clean, doc);
    target.appendChild(clean);
  }
};

export const sanitizeHtmlToFragment = (
  html: string,
  doc: Document,
): DocumentFragment => {
  const Parser = doc.defaultView?.DOMParser ?? DOMParser;
  const parsed = new Parser().parseFromString(html, "text/html");
  const fragment = doc.createDocumentFragment();
  appendSanitizedChildren(parsed.body, fragment, doc);
  return fragment;
};

const formatCommentDate = (iso: string, language: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  try {
    return new Intl.DateTimeFormat(language, { dateStyle: "long" }).format(
      date,
    );
  } catch {
    return iso;
  }
};

export const renderCommentItem = (
  comment: IssueComment,
  options: { repoOwner: string; language: string },
  doc: Document,
): HTMLLIElement => {
  const li = doc.createElement("li");
  li.className = "py-6 first:pt-5";

  const article = doc.createElement("article");

  const header = doc.createElement("header");
  header.className =
    "flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm";

  const authorGroup = doc.createElement("div");
  authorGroup.className = "flex items-center gap-2";

  if (comment.user) {
    const profileUrl = safeHttpUrl(comment.user.html_url, false);
    const authorContainer = doc.createElement(profileUrl ? "a" : "span");
    authorContainer.className =
      "inline-flex items-center gap-2 font-semibold text-fg";
    if (profileUrl) {
      authorContainer.setAttribute("href", profileUrl);
      authorContainer.setAttribute("target", "_blank");
      authorContainer.setAttribute("rel", "noopener noreferrer");
      authorContainer.classList.add("hover:underline");
    }

    const avatarSrc = safeHttpUrl(comment.user.avatar_url, true);
    if (avatarSrc) {
      const avatar = doc.createElement("img");
      avatar.setAttribute("src", avatarSrc);
      avatar.setAttribute("alt", "");
      avatar.setAttribute("width", "20");
      avatar.setAttribute("height", "20");
      avatar.setAttribute("loading", "lazy");
      avatar.className = "size-5 rounded-full";
      authorContainer.appendChild(avatar);
    }

    const login = doc.createElement("span");
    login.textContent = comment.user.login;
    authorContainer.appendChild(login);
    authorGroup.appendChild(authorContainer);

    if (comment.user.login.toLowerCase() === options.repoOwner.toLowerCase()) {
      const badge = doc.createElement("span");
      badge.className = "marker-stroke px-1 text-xs font-medium text-on-marker";
      badge.textContent = "Author";
      authorGroup.appendChild(badge);
    }
  } else {
    const ghost = doc.createElement("span");
    ghost.className = "font-medium text-faint";
    ghost.textContent = "ghost";
    authorGroup.appendChild(ghost);
  }

  header.appendChild(authorGroup);

  const commentUrl = safeHttpUrl(comment.html_url, false);
  const time = doc.createElement("time");
  time.setAttribute("datetime", comment.created_at);
  time.textContent = formatCommentDate(comment.created_at, options.language);
  if (commentUrl) {
    const timeLink = doc.createElement("a");
    timeLink.setAttribute("href", commentUrl);
    timeLink.setAttribute("target", "_blank");
    timeLink.setAttribute("rel", "noopener noreferrer");
    timeLink.className = "text-xs text-faint tabular-nums hover:text-fg";
    timeLink.appendChild(time);
    header.appendChild(timeLink);
  } else {
    time.className = "text-xs text-faint tabular-nums";
    header.appendChild(time);
  }

  const body = doc.createElement("div");
  body.className =
    "prose prose-sm mt-3 max-w-none break-keep break-words prose-code:before:content-none prose-code:after:content-none";
  if (typeof comment.body_html === "string" && comment.body_html.length > 0) {
    body.appendChild(sanitizeHtmlToFragment(comment.body_html, doc));
  } else {
    const p = doc.createElement("p");
    p.textContent = comment.body ?? "";
    body.appendChild(p);
  }

  article.append(header, body);
  li.appendChild(article);
  return li;
};

const setHidden = (el: HTMLElement | null, hidden: boolean): void => {
  if (!el) {
    return;
  }
  el.hidden = hidden;
  el.style.display = hidden ? "none" : "";
};

export const mountIssueComments = (
  section: HTMLElement,
  fetchFn: typeof fetch = fetch,
): void => {
  const doc = section.ownerDocument;
  const repo = section.dataset.repo ?? "";
  const repoOwner = section.dataset.owner ?? "";
  const number = section.dataset.number ?? "";
  const issueUrl = section.dataset.url ?? "";
  const language = section.dataset.lang ?? "en";

  const countEl = section.querySelector<HTMLElement>("[data-comments-count]");
  const loadBtn = section.querySelector<HTMLButtonElement>(
    "[data-comments-load]",
  );
  const loadingBar = section.querySelector<HTMLElement>(
    "[data-comments-loading]",
  );
  const statusEl = section.querySelector<HTMLElement>("[data-comments-status]");
  const listEl = section.querySelector<HTMLOListElement>(
    "[data-comments-list]",
  );
  const moreWrap = section.querySelector<HTMLElement>(
    "[data-comments-more-wrap]",
  );
  const moreBtn = section.querySelector<HTMLButtonElement>(
    "[data-comments-more]",
  );

  if (!loadBtn || !statusEl || !listEl || !moreWrap || !moreBtn) {
    return;
  }

  let nextPage = 1;
  let loadedCount = 0;
  let loading = false;

  const showErrorWithLink = (message: string): void => {
    statusEl.textContent = message;
    if (issueUrl) {
      statusEl.appendChild(doc.createTextNode(" "));
      const link = doc.createElement("a");
      link.href = issueUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.className = "pen-link text-fg";
      link.textContent = `View Issue #${number} on GitHub`;
      statusEl.appendChild(link);
    }
    setHidden(statusEl, false);
  };

  const loadComments = async (isInitial: boolean): Promise<void> => {
    if (loading) {
      return;
    }
    loading = true;
    const activeBtn = isInitial ? loadBtn : moreBtn;
    activeBtn.disabled = true;
    setHidden(loadingBar, false);
    if (isInitial) {
      setHidden(statusEl, true);
    }

    try {
      const endpoint = `https://api.github.com/repos/${repo}/issues/${number}/comments?per_page=${PER_PAGE}&page=${nextPage}`;
      const response = await fetchFn(endpoint, {
        headers: { Accept: "application/vnd.github.html+json" },
      });
      if (response.status === 403 || response.status === 429) {
        activeBtn.disabled = false;
        activeBtn.textContent = "Retry";
        showErrorWithLink("GitHub API rate limit reached for this network.");
        return;
      }
      if (!response.ok) {
        activeBtn.disabled = false;
        activeBtn.textContent = "Retry";
        showErrorWithLink(`Failed to load comments (HTTP ${response.status}).`);
        return;
      }

      const comments = (await response.json()) as IssueComment[];
      const hasMore = hasNextPage(response.headers.get("link"));
      for (const comment of comments) {
        listEl.appendChild(
          renderCommentItem(comment, { repoOwner, language }, doc),
        );
      }
      loadedCount += comments.length;
      nextPage += 1;

      if (countEl) {
        countEl.textContent = hasMore ? `${loadedCount}+` : String(loadedCount);
      }
      if (isInitial) {
        setHidden(loadBtn, true);
      }

      if (loadedCount === 0) {
        statusEl.textContent = "No comments yet.";
        setHidden(statusEl, false);
        setHidden(listEl, true);
      } else {
        setHidden(statusEl, true);
        setHidden(listEl, false);
      }

      if (hasMore) {
        setHidden(moreWrap, false);
        moreBtn.disabled = false;
        moreBtn.textContent = "Load more";
      } else {
        setHidden(moreWrap, true);
      }
    } catch {
      activeBtn.disabled = false;
      activeBtn.textContent = "Retry";
      showErrorWithLink("Network error while loading comments.");
    } finally {
      setHidden(loadingBar, true);
      loading = false;
    }
  };

  loadBtn.addEventListener("click", () => {
    void loadComments(true);
  });
  moreBtn.addEventListener("click", () => {
    void loadComments(false);
  });
};
