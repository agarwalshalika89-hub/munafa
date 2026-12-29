import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { ICON_PATHS } from "@/components/brand-icon";

describe("brand icons", () => {
  it.each(Object.entries(ICON_PATHS))("%s matches public/brand/icons", (name, path) => {
    expect(readFileSync(`public/brand/icons/${name}.svg`, "utf8")).toContain(`<path d="${path}"/>`);
  });
});

describe("web app manifest", () => {
  const m = manifest();

  it("installs as Munafa, opening Home with no browser bar", () => {
    expect(m).toMatchObject({ name: "Munafa", start_url: "/aaj", scope: "/", display: "standalone", theme_color: "#004C39" });
  });

  it("has 192px and 512px icons of the size it says", () => {
    expect(new Set(m.icons?.map((i) => i.sizes))).toEqual(new Set(["192x192", "512x512"]));
    for (const icon of m.icons ?? []) {
      const file = `public${icon.src}`;
      expect(existsSync(file), file).toBe(true);
      const png = readFileSync(file);
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(icon.sizes);
    }
  });
});
