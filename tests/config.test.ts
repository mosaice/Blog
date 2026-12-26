import { describe, expect, it } from "vitest";
import {
  assertBuildingConfiguredRepository,
  basePathFor,
  fontStylesheetFor,
  parseSiteConfig,
  siteLocationFor,
} from "../src/lib/config";

const issuesConfig = {
  websiteTitle: "Repozine",
  repoOwner: "zeikar",
  repoName: "repozine",
  source: "issues",
  googleAnalyticsId: "",
};

const without = (key: string): Record<string, unknown> => {
  const config: Record<string, unknown> = { ...issuesConfig };
  delete config[key];
  return config;
};

describe("parseSiteConfig", () => {
  it.each([
    ["a missing websiteTitle", without("websiteTitle"), /"websiteTitle"/],
    ["a blank repoOwner", { ...issuesConfig, repoOwner: "" }, /"repoOwner"/],
    ["a missing repoName", without("repoName"), /"repoName"/],
    ["a miscased source", { ...issuesConfig, source: "Issues" }, /"source"/],
    ["a blank language", { ...issuesConfig, language: "" }, /"language"/],
    [
      "a credit without a url",
      { ...issuesConfig, credit: { name: "Lab" } },
      /"credit"/,
    ],
    [
      "a giscus config that is not an object",
      { ...issuesConfig, giscus: null },
      /"giscus"/,
    ],
    [
      "a giscus config missing categoryId",
      {
        ...issuesConfig,
        giscus: { repoId: "R_1", category: "Announcements" },
      },
      /"giscus"/,
    ],
    [
      "a giscus config with a blank category",
      {
        ...issuesConfig,
        giscus: { repoId: "R_1", category: " ", categoryId: "DIC_1" },
      },
      /"giscus"/,
    ],
    [
      "a language that is not a tag",
      { ...issuesConfig, language: "Korean" },
      /"language"/,
    ],
    [
      "a language tag with a repeated region",
      { ...issuesConfig, language: "en-US-US" },
      /"language"/,
    ],
    [
      "discussions with an empty list of categories",
      { ...issuesConfig, source: "discussions", discussionCategory: [] },
      /"discussionCategory"/,
    ],
    [
      "a blank slug in the list of categories",
      {
        ...issuesConfig,
        source: "discussions",
        discussionCategory: ["posts", ""],
      },
      /"discussionCategory"/,
    ],
  ])("rejects %s", (_name, config, message) => {
    expect(() => parseSiteConfig(config)).toThrow(message);
  });

  it("keeps a credit and leaves it out otherwise", () => {
    const credit = { name: "Lab", url: "https://example.com/" };
    expect(parseSiteConfig({ ...issuesConfig, credit }).credit).toEqual(credit);
    expect(parseSiteConfig(issuesConfig)).not.toHaveProperty("credit");
  });

  it("keeps a valid giscus config in issues mode and leaves it out otherwise", () => {
    const giscus = {
      repoId: "MDEwOlJlcG9zaXRvcnkxMzMyMDg1MjM=",
      category: "Announcements",
      categoryId: "DIC_kwDOB_CZy84DOZrv",
    };
    expect(parseSiteConfig({ ...issuesConfig, giscus }).giscus).toEqual(giscus);
    expect(parseSiteConfig(issuesConfig)).not.toHaveProperty("giscus");
  });

  it("accepts a discussions config with a category", () => {
    const config = { ...issuesConfig, source: "discussions" };
    expect(parseSiteConfig({ ...config, discussionCategory: "Blog" })).toEqual({
      ...config,
      discussionCategories: ["Blog"],
      language: "en",
    });
  });

  it("publishes every category when discussions name none", () => {
    expect(
      parseSiteConfig({ ...issuesConfig, source: "discussions" })
        .discussionCategories,
    ).toEqual([]);
  });

  it("accepts a list of categories", () => {
    expect(
      parseSiteConfig({
        ...issuesConfig,
        source: "discussions",
        discussionCategory: ["posts", "notes"],
      }).discussionCategories,
    ).toEqual(["posts", "notes"]);
  });

  // the template's config.json may still carry one
  it("ignores the category in issues mode", () => {
    expect(
      parseSiteConfig({ ...issuesConfig, discussionCategory: "" })
        .discussionCategories,
    ).toEqual([]);
    expect(
      parseSiteConfig({ ...issuesConfig, discussionCategory: [] })
        .discussionCategories,
    ).toEqual([]);
  });

  it("keeps a language tag with a region", () => {
    expect(
      parseSiteConfig({ ...issuesConfig, language: "ko-KR" }).language,
    ).toBe("ko-KR");
  });

  it("turns Google Analytics off when the key is missing", () => {
    expect(
      parseSiteConfig(without("googleAnalyticsId")).googleAnalyticsId,
    ).toBe("");
  });
});

describe("assertBuildingConfiguredRepository", () => {
  it("rejects a build running in another repository, such as a fresh copy of the template", () => {
    expect(() =>
      assertBuildingConfiguredRepository("zeikar", "repozine", "alice/blog"),
    ).toThrow(/zeikar\/repozine.*alice\/blog/);
  });

  it("accepts the configured repository in any letter case", () => {
    expect(() =>
      assertBuildingConfiguredRepository(
        "Zeikar",
        "Repozine",
        "zeikar/repozine",
      ),
    ).not.toThrow();
  });

  it.each([undefined, ""])(
    "skips the check outside GitHub Actions (%j)",
    (running) => {
      expect(() =>
        assertBuildingConfiguredRepository("zeikar", "repozine", running),
      ).not.toThrow();
    },
  );
});

describe("siteLocationFor", () => {
  it.each([
    ["https://zeikar.dev/repozine", "https://zeikar.dev", "/repozine"],
    ["https://zeikar.dev/repozine/", "https://zeikar.dev", "/repozine"],
    ["https://zeikar.github.io", "https://zeikar.github.io", "/"],
    // a project repository with its own custom domain is served from that domain's root, not under /<repoName>
    ["https://blog.example.com", "https://blog.example.com", "/"],
  ])(
    "splits the Pages URL %s into the site %s and the base %s",
    (reported, site, base) => {
      expect(siteLocationFor(reported, "zeikar", "repozine")).toEqual({
        site,
        base,
      });
    },
  );

  it.each([undefined, "", "  "])(
    "falls back to the default github.io address when none is reported (%j)",
    (reported) => {
      expect(siteLocationFor(reported, "Zeikar", "repozine")).toEqual({
        site: "https://zeikar.github.io",
        base: "/repozine",
      });
      expect(siteLocationFor(reported, "zeikar", "zeikar.github.io")).toEqual({
        site: "https://zeikar.github.io",
        base: "/",
      });
    },
  );

  it.each(["zeikar.dev/repozine", "localhost:4321", "ftp://zeikar.dev"])(
    "rejects %j, which is not an http(s) URL",
    (reported) => {
      expect(() => siteLocationFor(reported, "zeikar", "repozine")).toThrow(
        /SITE_URL/,
      );
    },
  );
});

describe("basePathFor", () => {
  it("serves a project site under the repository name", () => {
    expect(basePathFor("zeikar", "repozine")).toBe("/repozine");
  });

  it.each(["zeikar.github.io", "Zeikar.GitHub.IO"])(
    "serves the owner's user site %j from the root",
    (repoName) => {
      expect(basePathFor("zeikar", repoName)).toBe("/");
    },
  );

  it("only treats a .github.io suffix as a user site", () => {
    expect(basePathFor("zeikar", "github.io-notes")).toBe("/github.io-notes");
  });

  it("serves another repository ending in .github.io under its own name", () => {
    expect(basePathFor("zeikar", "notes.github.io")).toBe("/notes.github.io");
  });
});

describe("fontStylesheetFor", () => {
  it.each(["ko", "KO", "ko-KR"])(
    "loads the Hangul faces for %j",
    (language) => {
      expect(fontStylesheetFor(language)).toBe("/src/styles/fonts-hangul.css");
    },
  );

  it.each(["en", "ja", "kok"])(
    "loads only the Latin faces for %j",
    (language) => {
      expect(fontStylesheetFor(language)).toBe("/src/styles/fonts-latin.css");
    },
  );
});
