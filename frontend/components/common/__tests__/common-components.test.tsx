import { fireEvent, render, screen } from "@testing-library/react";
import { Users } from "lucide-react";
import { describe, expect, it, vi } from "vitest";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { SearchBox } from "@/components/common/search-box";
import { StatCard } from "@/components/common/stat-card";

describe("StatCard", () => {
  it("shows the label, value and hint", () => {
    render(<StatCard label="Customers" value="42" hint="+3 this week" icon={Users} />);

    expect(screen.getByText("Customers")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText("+3 this week")).toBeInTheDocument();
  });
});

describe("EmptyState", () => {
  it("renders title, description and action", () => {
    render(
      <EmptyState
        title="No customers yet"
        description="Add your first customer."
        action={<button type="button">Add customer</button>}
      />,
    );

    expect(screen.getByRole("heading", { name: "No customers yet" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add customer" })).toBeInTheDocument();
  });
});

describe("ErrorState", () => {
  it("shows a friendly default message and retries", () => {
    const onRetry = vi.fn();
    render(<ErrorState onRetry={onRetry} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe("SearchBox", () => {
  it("reports changes and can be cleared", () => {
    const onChange = vi.fn();
    const { rerender } = render(<SearchBox value="" onChange={onChange} />);

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ram" } });
    expect(onChange).toHaveBeenLastCalledWith("ram");

    rerender(<SearchBox value="ram" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(onChange).toHaveBeenLastCalledWith("");
  });
});
