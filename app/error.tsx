"use client";

import { CircleAlert, RotateCcw } from "lucide-react";

export default function ErrorView({ reset }: {reset:()=>void}) {
  return <main className="error-page"><section className="error-card">
    <span className="section-icon warm"><CircleAlert size={19}/></span>
    <h1>Dashboard temporarily unavailable</h1>
    <p>Try again to reload the workspace. Contact your administrator if the problem persists.</p>
    <button className="button primary" onClick={reset}><RotateCcw size={15}/> Retry</button>
  </section></main>;
}
