import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchDiscussionCategories,
  fetchDiscussions,
  fetchIssues,
  fetchPinnedNumbers,
  fetchProfile,
  fetchRepositoryDescription,
  githubGraphql,
  type PostNode,
} from "../src/lib/github";

const fetchMock = vi.fn<typeof fetch>();

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status });

const initOf = (call: number): RequestInit | undefined =>
  fetchMock.mock.calls[call][1];

const variablesOf = (call: number): Record<string, unknown> =>
  JSON.parse(String(initOf(call)?.body)).variables;

const node = (number: number): PostNode => ({
  __typename: "Issue",
  number,
  title: `post ${number}`,
  body: "body",
  createdAt: "2021-02-18T14:50:29Z",
  url: `https://github.com/zeikar/repozine/issues/${number}`,
  author: { login: "zeikar" },
  repository: { nameWithOwner: "zeikar/repozine" },
  labels: { nodes: [] },
  comments: { totalCount: 0 },
  lastEditedAt: null,
  state: "OPEN",
});

const issuesPage = (
  nodes: PostNode[],
  endCursor: string | null,
  nameWithOwner = "zeikar/repozine",
): Response =>
  json({
    data: {
      repository: {
        nameWithOwner,
        posts: {
          pageInfo: { hasNextPage: endCursor !== null, endCursor },
          nodes,
        },
      },
    },
  });

beforeEach(() => {
  vi.stubEnv("GITHUB_TOKEN", "test-token");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  fetchMock.mockReset();
});

// runs a request whose retry waits on a timer, and returns its settled outcome
const settle = async <T>(request: Promise<T>) => {
  const outcome = request.then(
    (value) => ({ value }),
    (error: Error) => ({ error }),
  );
  await vi.runAllTimersAsync();
  return outcome;
};

describe("githubGraphql", () => {
  it("names GITHUB_TOKEN when it is not set", async () => {
    vi.stubEnv("GITHUB_TOKEN", undefined);

    await expect(githubGraphql("{ viewer { login } }", {})).rejects.toThrow(
      /GITHUB_TOKEN/,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the token and asks for next-generation global ids", async () => {
    fetchMock.mockResolvedValue(json({ data: {} }));

    await githubGraphql("{ viewer { login } }", {});

    const headers = new Headers(initOf(0)?.headers);
    expect(headers.get("Authorization")).toBe("Bearer test-token");
    expect(headers.get("X-Github-Next-Global-ID")).toBe("1");
  });

  it("includes the status of a non-200 response", async () => {
    fetchMock.mockResolvedValue(new Response("Unauthorized", { status: 401 }));

    await expect(githubGraphql("{ viewer { login } }", {})).rejects.toThrow(
      /401/,
    );
  });

  it.each([
    ["a server error", () => new Response("Bad Gateway", { status: 502 })],
    [
      "a dropped connection",
      () => Promise.reject(new TypeError("fetch failed")),
    ],
    [
      // fetch resolves once the headers arrive, so the body can still fail
      "a connection dropped while the body streams in",
      () =>
        new Response(
          new ReadableStream({
            start: (controller) =>
              controller.error(new TypeError("terminated")),
          }),
        ),
    ],
  ])("tries once more after %s, following a pause", async (_, failure) => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock
      .mockImplementationOnce(async () => failure())
      .mockResolvedValueOnce(json({ data: { viewer: { login: "zeikar" } } }));

    const request = githubGraphql("{ viewer { login } }", {});
    await vi.advanceTimersByTimeAsync(4999);
    expect(fetchMock).toHaveBeenCalledOnce();
    const { value } = (await settle(request)) as { value: unknown };

    expect(value).toEqual({ viewer: { login: "zeikar" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it("reports the second failure when the retry fails too", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock
      .mockResolvedValueOnce(new Response("Bad Gateway", { status: 502 }))
      .mockResolvedValueOnce(new Response("Unavailable", { status: 503 }));

    const { error } = (await settle(
      githubGraphql("{ viewer { login } }", {}),
    )) as { error: Error };

    expect(error.message).toMatch(/503/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([401, 403, 429])(
    "does not retry a %i, which would fail again",
    async (status) => {
      fetchMock.mockResolvedValue(new Response("", { status }));

      await expect(githubGraphql("{ viewer { login } }", {})).rejects.toThrow(
        String(status),
      );
      expect(fetchMock).toHaveBeenCalledOnce();
    },
  );

  it("includes the type and message of each GraphQL error", async () => {
    fetchMock.mockResolvedValue(
      json({
        data: null,
        errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }],
      }),
    );

    await expect(githubGraphql("{ viewer { login } }", {})).rejects.toThrow(
      /RATE_LIMITED: API rate limit exceeded/,
    );
  });
});

describe("fetchIssues", () => {
  it("follows the cursor across pages and concatenates the nodes", async () => {
    fetchMock
      .mockResolvedValueOnce(issuesPage([node(1), node(2)], "cursor-1"))
      .mockResolvedValueOnce(issuesPage([node(3)], null));

    const nodes = await fetchIssues("zeikar", "repozine");

    expect(nodes.map(({ number }) => number)).toEqual([1, 2, 3]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(variablesOf(0)).toMatchObject({
      owner: "zeikar",
      repo: "repozine",
      cursor: null,
    });
    expect(variablesOf(1)).toMatchObject({
      owner: "zeikar",
      repo: "repozine",
      cursor: "cursor-1",
    });
  });

  it("throws when the repository now resolves to another name", async () => {
    fetchMock.mockResolvedValue(
      issuesPage([node(1)], null, "zeikar/renamed-repo"),
    );

    await expect(fetchIssues("zeikar", "repozine")).rejects.toThrow(
      /zeikar\/renamed-repo/,
    );
  });

  it("accepts the repository name in another letter case", async () => {
    fetchMock.mockResolvedValue(issuesPage([node(1)], null, "Zeikar/RepoZine"));

    await expect(fetchIssues("zeikar", "repozine")).resolves.toHaveLength(1);
  });

  it("queries issue comments and preserves returned comment nodes", async () => {
    const comment = {
      id: "IC_1",
      body: "Great post!",
      createdAt: "2026-01-01T00:00:00Z",
      lastEditedAt: null,
      url: "https://github.com/zeikar/repozine/issues/1#issuecomment-1",
      author: {
        login: "alice",
        avatarUrl: "https://avatars.githubusercontent.com/u/1",
        url: "https://github.com/alice",
      },
    };
    fetchMock.mockResolvedValue(
      issuesPage(
        [
          {
            ...node(1),
            comments: { totalCount: 1, nodes: [comment] },
          },
        ],
        null,
      ),
    );

    const nodes = await fetchIssues("zeikar", "repozine");
    const query = JSON.parse(String(initOf(0)?.body)).query as string;

    expect(query).toContain("comments(first: 100)");
    expect(query).toContain("author { login avatarUrl url }");
    expect(nodes[0].comments).toEqual({ totalCount: 1, nodes: [comment] });
  });
});

describe("fetchDiscussionCategories", () => {
  const categories = (slugs: string[], hasDiscussionsEnabled = true) =>
    json({
      data: {
        repository: {
          id: "R_1",
          hasDiscussionsEnabled,
          discussionCategories: {
            nodes: slugs.map((slug) => ({ id: `DIC_${slug}`, slug })),
          },
        },
      },
    });

  it("returns the repository id and the ids of the listed categories", async () => {
    fetchMock.mockResolvedValue(categories(["general", "posts", "notes"]));

    await expect(
      fetchDiscussionCategories("zeikar", "repozine", ["notes", "posts"]),
    ).resolves.toEqual({
      repoId: "R_1",
      categoryIds: ["DIC_posts", "DIC_notes"],
    });
  });

  // a slug listed twice would otherwise publish its posts twice
  it("returns each category once", async () => {
    fetchMock.mockResolvedValue(categories(["posts"]));

    await expect(
      fetchDiscussionCategories("zeikar", "repozine", ["posts", "posts"]),
    ).resolves.toMatchObject({ categoryIds: ["DIC_posts"] });
  });

  it("names the missing slugs and lists the available ones", async () => {
    fetchMock.mockResolvedValue(categories(["general", "posts"]));

    await expect(
      fetchDiscussionCategories("zeikar", "repozine", [
        "Posts",
        "posts",
        "notes",
      ]),
    ).rejects.toThrow(/"Posts", "notes"; available slugs: general, posts/);
  });

  it("says so when the repository has no categories", async () => {
    fetchMock.mockResolvedValue(categories([]));

    await expect(
      fetchDiscussionCategories("zeikar", "repozine", ["posts"]),
    ).rejects.toThrow(/available slugs: none/);
  });

  // a repository made from the template starts with Discussions off, while config.json publishes from them
  it("says where to turn Discussions on when they are off", async () => {
    fetchMock.mockResolvedValue(categories([], false));

    await expect(
      fetchDiscussionCategories("someone", "blog", ["posts"]),
    ).rejects.toThrow(
      /Discussions are turned off in someone\/blog.*Settings.*"source": "issues"/,
    );
  });
});

describe("fetchProfile", () => {
  const owner = (repositoryOwner: unknown) =>
    json({ data: { repositoryOwner } });
  const user = {
    __typename: "User",
    login: "zeikar",
    name: "Zeikar",
    bio: null,
    avatarUrl: "https://avatars.githubusercontent.com/u/1",
    url: "https://github.com/zeikar",
    followers: { totalCount: 1 },
    following: { totalCount: 2 },
  };

  it("returns the owner's profile", async () => {
    fetchMock.mockResolvedValue(owner(user));

    const { __typename: _, ...profile } = user;
    await expect(fetchProfile("zeikar")).resolves.toEqual(profile);
  });

  // only posts written by repoOwner are published, and an organization writes none
  it("says repoOwner must be a user account when it names an organization", async () => {
    fetchMock.mockResolvedValue(
      owner({ __typename: "Organization", login: "withastro" }),
    );

    await expect(fetchProfile("withastro")).rejects.toThrow(
      /"repoOwner" "withastro" is an organization.*repository has to belong to a user account/,
    );
  });

  it("names the account that doesn't exist", async () => {
    fetchMock.mockResolvedValue(owner(null));

    await expect(fetchProfile("nobody-here")).rejects.toThrow(
      /no GitHub account named "nobody-here"/,
    );
  });
});

describe("fetchDiscussions", () => {
  it("lists the category's discussions across pages", async () => {
    fetchMock
      .mockResolvedValueOnce(issuesPage([node(1)], "cursor-1"))
      .mockResolvedValueOnce(issuesPage([node(2)], null));

    const nodes = await fetchDiscussions("zeikar", "repozine", "DIC_2");

    expect(nodes.map(({ number }) => number)).toEqual([1, 2]);
    expect(variablesOf(0)).toMatchObject({ categoryId: "DIC_2", cursor: null });
    expect(variablesOf(1)).toMatchObject({
      categoryId: "DIC_2",
      cursor: "cursor-1",
    });
  });

  it("lists every category's discussions for a null category", async () => {
    fetchMock.mockResolvedValue(issuesPage([node(1)], null));

    await fetchDiscussions("zeikar", "repozine", null);

    expect(variablesOf(0)).toMatchObject({ categoryId: null });
  });

  // the default order is by last update, which moves a discussion updated between two page requests
  it("pages in creation order", async () => {
    fetchMock.mockResolvedValue(issuesPage([node(1)], null));

    await fetchDiscussions("zeikar", "repozine", "DIC_2");

    expect(JSON.parse(String(initOf(0)?.body)).query).toContain(
      "orderBy: { field: CREATED_AT, direction: ASC }",
    );
  });
});

describe("fetchPinnedNumbers", () => {
  it.each([
    ["issues", "pinnedIssues"],
    ["discussions", "pinnedDiscussions"],
  ] as const)("reads the pinned %s", async (source, connection) => {
    fetchMock.mockResolvedValue(
      json({
        data: {
          repository: {
            pins: { nodes: [{ post: { number: 3 } }, { post: { number: 9 } }] },
          },
        },
      }),
    );

    const pinned = await fetchPinnedNumbers("zeikar", "repozine", source);

    expect([...pinned]).toEqual([3, 9]);
    expect(JSON.parse(String(initOf(0)?.body)).query).toContain(connection);
    expect(variablesOf(0)).toEqual({ owner: "zeikar", repo: "repozine" });
  });
});

describe("fetchRepositoryDescription", () => {
  it.each([
    ["the description", "Turn issues into a blog", "Turn issues into a blog"],
    ["null for a blank description", "  ", null],
    ["null when there is none", null, null],
  ])("returns %s", async (_, description, expected) => {
    fetchMock.mockResolvedValue(
      json({ data: { repository: { description } } }),
    );

    await expect(
      fetchRepositoryDescription("zeikar", "repozine"),
    ).resolves.toBe(expected);
    expect(variablesOf(0)).toEqual({ owner: "zeikar", repo: "repozine" });
  });
});
