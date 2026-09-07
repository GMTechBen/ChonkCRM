import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithClient } from "@/test/render";
import { effective } from "./ContactPreferences";

// Mock the API client: preferences() returns one opt-out row; setPreference is a spy.
const setPreference = vi.fn().mockResolvedValue(undefined);
const preferences = vi.fn().mockResolvedValue([{ topic: "fundraising", channel: "email", subscribed: false }]);
vi.mock("@/lib/api", () => ({
  api: { comms: { preferences: (id: string) => preferences(id), setPreference: (id: string, b: unknown) => setPreference(id, b) } },
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// Imported after the mock so the component picks up the mocked api.
import { ContactPreferences } from "./ContactPreferences";

describe("effective (opt-out model)", () => {
  it("defaults to subscribed when no row exists", () => {
    expect(effective([], "newsletter", "email")).toBe(true);
  });
  it("honors an explicit unsubscribe row", () => {
    expect(effective([{ topic: "events", channel: "sms", subscribed: false }], "events", "sms")).toBe(false);
  });
});

describe("<ContactPreferences>", () => {
  beforeEach(() => {
    setPreference.mockClear();
    preferences.mockClear();
  });

  it("renders the topic matrix and reflects stored opt-outs", async () => {
    renderWithClient(<ContactPreferences contactId="c1" />);
    await screen.findByText("Fundraising appeals"); // static labels render immediately

    const emailCheckbox = (label: string) =>
      within(screen.getByText(label).closest("tr")!).getAllByRole("checkbox")[0] as HTMLInputElement;

    // Wait for the async preferences() query to resolve, then verify state:
    // fundraising/email is opted out (unchecked); newsletter/email defaults on.
    await waitFor(() => expect(emailCheckbox("Fundraising appeals").checked).toBe(false));
    expect(emailCheckbox("Newsletter").checked).toBe(true);
  });

  it("calls setPreference with the toggled value", async () => {
    const user = userEvent.setup();
    renderWithClient(<ContactPreferences contactId="c1" />);
    const newsletterRow = (await screen.findByText("Newsletter")).closest("tr")!;
    const newsEmail = within(newsletterRow).getAllByRole("checkbox")[0];

    await user.click(newsEmail); // was on → turning off

    await waitFor(() =>
      expect(setPreference).toHaveBeenCalledWith("c1", { topic: "newsletter", channel: "email", subscribed: false }),
    );
  });
});
