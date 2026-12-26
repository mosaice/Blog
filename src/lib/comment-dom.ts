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
  const article = doc.createElement("article");
  article.className = "rounded-lg border border-rule bg-surface/40 p-4 sm:p-5";

  const header = doc.createElement("header");
  header.className = "flex flex-wrap items-center gap-2 text-sm text-muted";

  if (comment.user) {
    const profileUrl = safeHttpUrl(comment.user.html_url, false);
    const authorContainer = doc.createElement(profileUrl ? "a" : "span");
    authorContainer.className =
      "inline-flex items-center gap-2 font-medium text-fg";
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
      avatar.setAttribute("width", "24");
      avatar.setAttribute("height", "24");
      avatar.setAttribute("loading", "lazy");
      avatar.className = "h-6 w-6 rounded-full border border-rule";
      authorContainer.appendChild(avatar);
    }

    const login = doc.createElement("span");
    login.textContent = comment.user.login;
    authorContainer.appendChild(login);
    header.appendChild(authorContainer);

    if (comment.user.login.toLowerCase() === options.repoOwner.toLowerCase()) {
      const badge = doc.createElement("span");
      badge.className =
        "rounded border border-rule px-1.5 py-0.5 text-xs text-muted";
      badge.textContent = "Author";
      header.appendChild(badge);
    }
  } else {
    const ghost = doc.createElement("span");
    ghost.className = "font-medium text-faint";
    ghost.textContent = "ghost";
    header.appendChild(ghost);
  }

  const sep = doc.createElement("span");
  sep.setAttribute("aria-hidden", "true");
  sep.textContent = "·";
  header.appendChild(sep);

  const commentUrl = safeHttpUrl(comment.html_url, false);
  const time = doc.createElement("time");
  time.setAttribute("datetime", comment.created_at);
  time.textContent = formatCommentDate(comment.created_at, options.language);
  if (commentUrl) {
    const timeLink = doc.createElement("a");
    timeLink.setAttribute("href", commentUrl);
    timeLink.setAttribute("target", "_blank");
    timeLink.setAttribute("rel", "noopener noreferrer");
    timeLink.className = "hover:text-fg hover:underline";
    timeLink.appendChild(time);
    header.appendChild(timeLink);
  } else {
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
