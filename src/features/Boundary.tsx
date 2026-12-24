// Keeps a fault in one page from taking the whole window down (a blank white screen).
import React from "react";
import { setState } from "../store";

export class Boundary extends React.Component<{ children: React.ReactNode; root?: boolean }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: React.ErrorInfo) { console.error("DriftKord page fault", error, info.componentStack); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const root = this.props.root;
    return (
      <div className={`fault ${root ? "fault-root" : ""}`} role="alert">
        <h2>{root ? "DriftKord ran into a problem" : "This page ran into a problem"}</h2>
        <p>Your music, library and settings are safe{root ? "." : ", and playback isn't affected."}</p>
        <div className="fault-actions">
          <button className="btn primary" onClick={() => (root ? location.reload() : this.setState({ error: null }))}>{root ? "Reload DriftKord" : "Try again"}</button>
          {!root && <button className="btn" onClick={() => { this.setState({ error: null }); setState({ view: "home" }); }}>Go to Home</button>}
          <button className="btn" onClick={() => navigator.clipboard.writeText(`${error.message}\n${error.stack ?? ""}`)}>Copy details</button>
        </div>
        <code>{error.message}</code>
      </div>
    );
  }
}
