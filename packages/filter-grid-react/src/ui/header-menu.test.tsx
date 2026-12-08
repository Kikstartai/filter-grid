import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { GridColumn } from "@kikstart/filter-grid";
import { formatMessage, type Format } from "@kikstart/filter-grid/messages";

import type { HeaderControls } from "./header-sorts.ts";
import {
  createHeaderMenus,
  HeaderMenu,
  HeaderMenuButton,
  HeaderMenusContext,
  menuItemLabel,
} from "./header-menu.tsx";

const noop = () => undefined;

const NAME: GridColumn = {
  field: { key: "name", label: "Name", type: "text" },
  width: 150,
  minWidth: 60,
  pinned: false,
  start: 0,
};

const BARE: HeaderControls = { onResize: noop, onReorder: noop };

const PINNABLE: HeaderControls = { ...BARE, onPin: noop, onHide: noop };

describe("the header menu button", () => {
  test("outside a grid's header menus it draws nothing", () => {
    expect(
      renderToStaticMarkup(
        <HeaderMenuButton column={NAME} controls={PINNABLE} />,
      ),
    ).toBe("");
  });

  test("a column with nothing to offer has no button", () => {
    const html = renderToStaticMarkup(
      <HeaderMenusContext value={createHeaderMenus()}>
        <HeaderMenuButton column={NAME} controls={BARE} />
      </HeaderMenusContext>,
    );
    expect(html).toBe("");
  });

  test("a column with actions is named after its label and marked while filtered", () => {
    const menus = createHeaderMenus();
    const idle = renderToStaticMarkup(
      <HeaderMenusContext value={menus}>
        <HeaderMenuButton column={NAME} controls={PINNABLE} />
      </HeaderMenusContext>,
    );
    expect(idle).toContain('data-header-menu="name"');
    expect(idle).toContain('aria-label="Name options"');
    expect(idle).not.toContain("data-active");
    const filtered = renderToStaticMarkup(
      <HeaderMenusContext value={menus}>
        <HeaderMenuButton
          column={NAME}
          controls={{ ...PINNABLE, activeFilters: ["name"] }}
        />
      </HeaderMenusContext>,
    );
    expect(filtered).toContain('data-active=""');
  });
});

describe("the header menu", () => {
  test("closed, neither the menu nor the filter popover is on the page", () => {
    const html = renderToStaticMarkup(
      <HeaderMenu
        menus={createHeaderMenus()}
        columns={[NAME]}
        controls={PINNABLE}
        getAnchor={() => null}
      />,
    );
    expect(html).not.toContain('data-part="header-menu"');
    expect(html).not.toContain('data-part="header-filter"');
  });
});

describe("the header menu's group item", () => {
  test("names its column", () => {
    const format: Format = (key, params) =>
      formatMessage(undefined, "en", key, params);
    expect(
      menuItemLabel(
        format,
        { key: "channel", label: "Channel", type: "text" },
        "group",
      ),
    ).toBe("Group by Channel");
  });
});

describe("the header menu's filter item", () => {
  test("reads Filter, with no ellipsis", () => {
    const format: Format = (key, params) =>
      formatMessage(undefined, "en", key, params);
    expect(menuItemLabel(format, NAME.field, "filter")).toBe("Filter");
  });
});
