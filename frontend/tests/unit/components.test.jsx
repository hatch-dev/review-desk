// Shared UI components touched by recent responsive / UX changes.
import { describe, test, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { createRef } from "react";
import DataTable, { RowActionsMenu } from "../../components/DataTable";
import { ClampedText } from "../../components/RichCaption";
import { RichCommentEditor, RichCommentContent } from "../../components/RichCommentEditor";

afterEach(cleanup);

const rows = [
  { id: 1, name: "Alpha", owner: "raj@hatch2web.net" },
  { id: 2, name: "Beta", owner: "mridul@hatch2web.net" },
  { id: 3, name: "Gamma", owner: "x@y.z" },
];
const columns = [
  { key: "name", header: "Name" },
  { key: "owner", header: "Owner" },
  { key: "options", header: "Actions", render: () => <RowActionsMenu onEdit={() => {}} onDelete={() => {}} /> },
];

describe("DataTable", () => {
  test("defaults to list view with a List/Grid toggle", () => {
    const { container } = render(<DataTable columns={columns} data={rows} />);
    expect(container.querySelector("table.data-table")).toBeTruthy();
    expect(screen.getByRole("button", { name: "List view" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Grid view" })).toBeTruthy();
  });

  test("defaultView='grid' opens in cards; the toggle still switches back", () => {
    const { container } = render(<DataTable columns={columns} data={rows} defaultView="grid" />);
    expect(container.querySelectorAll(".data-card").length).toBe(3);
    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    expect(container.querySelector("table.data-table")).toBeTruthy();
  });

  test("view='grid' + hideViewToggle → grid only, no toggle (dashboard on phones)", () => {
    const { container } = render(<DataTable columns={columns} data={rows} view="grid" hideViewToggle />);
    expect(container.querySelector(".data-table-view-toggle")).toBeNull();
    expect(container.querySelectorAll(".data-card").length).toBe(3);
  });

  test("REGRESSION: the ⋮ menu is pinned to the card's top corner, not rendered in the field list", () => {
    const { container } = render(<DataTable columns={columns} data={rows} defaultView="grid" />);
    const card = container.querySelector(".data-card");
    expect(card.classList.contains("has-card-menu")).toBe(true);
    const menu = card.querySelector(":scope > .data-card-menu");
    expect(menu).toBeTruthy();
    expect(menu.querySelector(".table-actions-trigger")).toBeTruthy();
    // exactly one trigger per card, and none inside the fields block
    expect(card.querySelectorAll(".table-actions-trigger").length).toBe(1);
    expect(card.querySelector(".data-card-fields .table-actions-trigger")).toBeNull();
  });

  test("non-menu action columns (e.g. a Preview button) stay in the card body", () => {
    const cols = [{ key: "name", header: "Name" }, { key: "options", header: "Actions", render: () => <button>Preview</button> }];
    const { container } = render(<DataTable columns={cols} data={rows} defaultView="grid" />);
    const card = container.querySelector(".data-card");
    expect(card.classList.contains("has-card-menu")).toBe(false);
    expect(within(card).getByRole("button", { name: "Preview" })).toBeTruthy();
  });

  test("the ⋮ menu opens its items in a portal on <body> (cannot be clipped by the card)", () => {
    const { container } = render(<DataTable columns={columns} data={rows} defaultView="grid" />);
    fireEvent.click(container.querySelector(".data-card .table-actions-trigger"));
    const dropdown = document.body.querySelector(":scope > .table-actions-dropdown");
    expect(dropdown).toBeTruthy();
    expect(within(dropdown).getByRole("menuitem", { name: /Edit/ })).toBeTruthy();
    expect(within(dropdown).getByRole("menuitem", { name: /Delete/ })).toBeTruthy();
  });

  test("pagination: count text and next/previous", () => {
    const many = Array.from({ length: 13 }, (_, i) => ({ id: i + 1, name: `Row ${i + 1}`, owner: "-" }));
    const { container } = render(<DataTable columns={columns.slice(0, 2)} data={many} pageSize={6} itemLabel="projects" />);
    expect(screen.getByText("Showing 1 to 6 of 13 projects")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("Showing 7 to 12 of 13 projects")).toBeTruthy();
    expect(container.querySelectorAll("tbody tr").length).toBe(6);
  });

  test("empty data shows the empty message", () => {
    render(<DataTable columns={columns} data={[]} emptyMessage="No assigned projects." />);
    expect(screen.getByText("No assigned projects.")).toBeTruthy();
  });
});

describe("ClampedText (Creative Options captions)", () => {
  const overflow = (scrollHeight, clientHeight) => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(scrollHeight);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(clientHeight);
  };

  test("long text: clamped to 3 lines with Show more → Show less", () => {
    overflow(300, 60);
    const { container } = render(<ClampedText text={"Long caption ".repeat(80)} lines={3} />);
    const body = container.querySelector(".clamped-text-body");
    expect(body.classList.contains("is-clamped")).toBe(true);
    expect(body.style.getPropertyValue("--clamp-lines")).toBe("3");
    const toggle = screen.getByRole("button", { name: "Show more" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(body.classList.contains("is-clamped")).toBe(false);
    expect(screen.getByRole("button", { name: "Show less" }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(body.classList.contains("is-clamped")).toBe(true);
  });

  test("short text: no toggle at all", () => {
    overflow(40, 60);
    render(<ClampedText text="Short caption" lines={3} />);
    expect(screen.queryByRole("button", { name: /Show/ })).toBeNull();
  });

  test("renders **bold** and escapes markup in plain-text captions", () => {
    overflow(40, 60);
    const { container } = render(<ClampedText text={"**Bold** <script>x</script>"} />);
    expect(container.querySelector("strong").textContent).toBe("Bold");
    expect(container.querySelector("script")).toBeNull();
  });
});

describe("RichCommentEditor / RichCommentContent", () => {
  test("toolbar exposes accessible formatting buttons", () => {
    render(<RichCommentEditor />);
    for (const name of ["Bold (Ctrl+B)", "Italic (Ctrl+I)", "Underline (Ctrl+U)", "Bulleted list", "Numbered list", "Add link"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(screen.getByRole("textbox").getAttribute("aria-multiline")).toBe("true");
  });

  test("ref API matches the old <textarea>: value get/set, empty → ''", () => {
    const ref = createRef();
    const onChange = vi.fn();
    render(<RichCommentEditor ref={ref} onChange={onChange} />);
    expect(ref.current.value).toBe("");
    ref.current.value = "Marked this promotion as needing changes.";
    expect(ref.current.value).toBe("<p>Marked this promotion as needing changes.</p>");
    expect(ref.current.text).toBe("Marked this promotion as needing changes.");
    expect(onChange).toHaveBeenCalled();
    ref.current.value = "";
    expect(ref.current.value).toBe("");
  });

  test("value read back from the editor is sanitized", () => {
    const ref = createRef();
    render(<RichCommentEditor ref={ref} />);
    screen.getByRole("textbox").innerHTML = '<p onclick="x()">hi<img src=x onerror=alert(1)></p>';
    expect(ref.current.value).toBe("<p>hi</p>");
  });

  test("stored comments render safely (legacy text and rich HTML)", () => {
    const { container, rerender } = render(<RichCommentContent body={"Plain\nline"} />);
    expect(container.innerHTML).toContain("Plain<br>line");
    rerender(<RichCommentContent body={'<p>Rich <strong>text</strong></p><script>alert(1)</script>'} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("strong").textContent).toBe("text");
    expect(container.querySelector(".comment-body.rich-comment-content")).toBeTruthy();
  });
});
