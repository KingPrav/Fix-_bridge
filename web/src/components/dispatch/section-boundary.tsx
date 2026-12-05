"use client";

import { Component, type ReactNode } from "react";

/** Keeps one failing section from taking down the whole board. */
export class SectionBoundary extends Component<{ name: string; children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  render() {
    if (this.state.error) {
      return (
        <div role="alert" className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          The {this.props.name} section could not be drawn ({this.state.error}).{" "}
          <button type="button" className="underline underline-offset-4" onClick={() => this.setState({ error: null })}>
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
