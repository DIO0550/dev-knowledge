import path from "node:path";
import { themes as prismThemes } from "prism-react-renderer";
import type { Config } from "@docusaurus/types";
import type * as Preset from "@docusaurus/preset-classic";

// This runs in Node.js - Don't use client-side code here (browser APIs, JSX...)

const config: Config = {
  title: "dev-knowledge",
  tagline: "プログラミングで得た知見・遭遇した問題と解決策",
  favicon: "img/favicon.ico",

  // Future flags, see https://docusaurus.io/docs/api/docusaurus-config#future
  future: {
    v4: true, // Improve compatibility with the upcoming Docusaurus v4
  },

  // Set the production url of your site here
  url: "https://DIO0550.github.io",
  // Set the /<baseUrl>/ pathname under which your site is served
  // For GitHub pages deployment, it is often '/<projectName>/'
  baseUrl: "/dev-knowledge/",

  // GitHub pages deployment config.
  // If you aren't using GitHub pages, you don't need these.
  organizationName: "DIO0550", // Usually your GitHub org/user name.
  projectName: "dev-knowledge", // Usually your repo name.

  onBrokenLinks: "throw",

  // Even if you don't use internationalization, you can use this field to set
  // useful metadata like html lang. For example, if your site is Chinese, you
  // may want to replace "en" with "zh-Hans".
  i18n: {
    defaultLocale: "ja",
    locales: ["ja"],
  },

  presets: [
    [
      "classic",
      {
        docs: {
          sidebarPath: "./sidebars.ts",
          // Please change this to your repo.
          // Remove this to remove the "edit this page" links.
          editUrl:
            "https://github.com/DIO0550/dev-knowledge/tree/main/dev-knowledge/",
        },
        blog: false,
        theme: {
          customCss: "./src/css/custom.css",
        },
      } satisfies Preset.Options,
    ],
  ],

  plugins: [
    "./plugins/json-api.ts",
    ({ siteDir }) => ({
      name: "article-views",
      configureWebpack: () => ({
        module: {
          rules: [
            {
              test: /\.md$/,
              include: path.join(siteDir, "docs") + path.sep,
              enforce: "pre",
              loader: require.resolve("./plugins/article-views.cjs"),
            },
          ],
        },
      }),
    }),
  ],

  themeConfig: {
    // Replace with your project's social card
    image: "img/docusaurus-social-card.jpg",
    colorMode: {
      respectPrefersColorScheme: true,
    },
    navbar: {
      title: "dev-knowledge",
      logo: {
        alt: "dev-knowledge Logo",
        src: "img/logo.svg",
      },
      items: [
        {
          type: "docSidebar",
          sidebarId: "tutorialSidebar",
          position: "left",
          label: "ナレッジ",
        },
        {
          href: "https://github.com/DIO0550/dev-knowledge",
          label: "GitHub",
          position: "right",
        },
      ],
    },
    footer: {
      style: "dark",
      links: [
        {
          title: "ナレッジ",
          items: [
            {
              label: "React",
              to: "/docs/category/react",
            },
            {
              label: "Rust",
              to: "/docs/category/rust",
            },
            {
              label: "TypeScript",
              to: "/docs/category/typescript",
            },
            {
              label: "Data Modeling",
              to: "/docs/category/data-modeling",
            },
          ],
        },
        {
          title: "More",
          items: [
            {
              label: "GitHub",
              href: "https://github.com/DIO0550/dev-knowledge",
            },
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} dev-knowledge. Built with Docusaurus.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ["java", "bash", "diff", "csharp", "fsharp", "makefile"],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
