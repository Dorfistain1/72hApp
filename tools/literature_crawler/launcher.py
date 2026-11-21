"""Tkinter control panel for litcrawl. Start it with start.bat.

Runs the real `litcrawl` CLI as a child process. Pause = graceful stop (the job
in flight finishes and is committed); Start again resumes from the DB.
"""
from __future__ import annotations

import os
import queue
import signal
import sqlite3
import subprocess
import sys
import threading
import time
import tkinter as tk
import webbrowser
from pathlib import Path
from tkinter import ttk

ROOT = Path(__file__).resolve().parent
LITCRAWL = [sys.executable, "-m", "litcrawler.cli"]
DB = ROOT / "data" / "research.db"
VIEWER_URL = "http://127.0.0.1:8765/"
DOCKER_EXE = r"C:\Program Files\Docker\Docker\Docker Desktop.exe"
ENV = {**os.environ, "PYTHONIOENCODING": "utf-8", "NO_COLOR": "1", "TERM": "dumb"}
NEW_GROUP = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)


def sh(cmd: list[str], timeout: int = 60) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, timeout=timeout,
                          encoding="utf-8", errors="replace")


class App(tk.Tk):
    def __init__(self) -> None:
        super().__init__()
        self.title("litcrawl control")
        self.geometry("780x640")
        self.proc: subprocess.Popen | None = None
        self.viewer: subprocess.Popen | None = None
        self.lines: queue.Queue[str] = queue.Queue()
        self.mode = tk.StringVar(value="auto")
        self.vars = {k: tk.StringVar(value=v) for k, v in
                     dict(max_minutes="", disc="20", score="20", max_hours="").items()}
        self._build()
        self.protocol("WM_DELETE_WINDOW", self._close)
        self.after(300, self._pump)
        self.after(500, self._refresh_status)
        threading.Thread(target=self._ensure_searxng, daemon=True).start()

    def _build(self) -> None:
        top = ttk.LabelFrame(self, text="What to run")
        top.pack(fill="x", padx=10, pady=8)
        for text, val in (("Crawler only (search + enrich + fetch)", "run"),
                          ("Scorer only (Qwen)", "score"),
                          ("Automated (alternate crawl / score slices)", "auto")):
            ttk.Radiobutton(top, text=text, variable=self.mode, value=val, command=self._mode_changed).pack(anchor="w", padx=8)
        opts = ttk.Frame(top)
        opts.pack(fill="x", padx=8, pady=6)
        self.entries: dict[str, ttk.Entry] = {}
        for i, (key, label) in enumerate((("max_minutes", "Max minutes (crawler/scorer, blank = until done)"),
                                          ("disc", "Auto: crawl slice (min)"),
                                          ("score", "Auto: score slice (min)"),
                                          ("max_hours", "Auto: max hours (blank = until done)"))):
            ttk.Label(opts, text=label).grid(row=i, column=0, sticky="w")
            self.entries[key] = ttk.Entry(opts, textvariable=self.vars[key], width=8)
            self.entries[key].grid(row=i, column=1, padx=8)
        self._mode_changed()

        btns = ttk.Frame(self)
        btns.pack(fill="x", padx=10)
        self.start_b = ttk.Button(btns, text="Start / Resume", command=self.start)
        self.pause_b = ttk.Button(btns, text="Pause", command=self.pause, state="disabled")
        self.kill_b = ttk.Button(btns, text="Force stop", command=self.force, state="disabled")
        for b in (self.start_b, self.pause_b, self.kill_b):
            b.pack(side="left", padx=4)
        ttk.Button(btns, text="Open viewer", command=self.open_viewer).pack(side="right", padx=4)
        ttk.Button(btns, text="Stop viewer", command=self.stop_viewer).pack(side="right", padx=4)

        self.state_l = ttk.Label(self, text="Idle", font=("Segoe UI", 10, "bold"))
        self.state_l.pack(anchor="w", padx=12, pady=(8, 0))
        self.searx_l = ttk.Label(self, text="SearXNG: checking...")
        self.searx_l.pack(anchor="w", padx=12)
        self.stats_l = ttk.Label(self, text="")
        self.stats_l.pack(anchor="w", padx=12, pady=(0, 4))

        self.log = tk.Text(self, height=18, wrap="none", state="disabled", font=("Consolas", 9))
        self.log.pack(fill="both", expand=True, padx=10, pady=(0, 10))

    def _mode_changed(self) -> None:
        m = self.mode.get()
        on = {"max_minutes": m in ("run", "score"), "disc": m == "auto", "score": m == "auto", "max_hours": m == "auto"}
        for k, e in self.entries.items():
            e.configure(state="normal" if on[k] else "disabled")

    # --- logging / status -------------------------------------------------
    def _log(self, text: str) -> None:
        self.lines.put(text)

    def _pump(self) -> None:
        try:
            chunk = []
            while True:
                chunk.append(self.lines.get_nowait())
        except queue.Empty:
            pass
        if chunk:
            self.log.configure(state="normal")
            self.log.insert("end", "\n".join(chunk) + "\n")
            self.log.see("end")
            self.log.configure(state="disabled")
        self.after(300, self._pump)

    def _refresh_status(self) -> None:
        try:
            c = sqlite3.connect(f"file:{DB}?mode=ro", uri=True, timeout=2)
            works = c.execute("select count(*) from works").fetchone()[0]
            jobs = dict(((t, s), n) for t, s, n in c.execute("select job_type,state,count(*) from crawl_jobs group by 1,2"))
            sj = dict(c.execute("select state,count(*) from search_jobs group by 1").fetchall())
            c.close()
            self.stats_l.configure(text=(
                f"works {works} | search jobs: {sj.get('completed', 0)} done, {sj.get('pending', 0)} pending | "
                f"scored {jobs.get(('score', 'completed'), 0)}, to score {jobs.get(('score', 'pending'), 0)}"))
        except Exception:
            self.stats_l.configure(text="(database not available yet)")
        self.after(5000, self._refresh_status)

    # --- SearXNG ------------------------------------------------------------
    def _searx_up(self) -> bool:
        try:
            import urllib.request
            urllib.request.urlopen("http://127.0.0.1:8080/search?q=test&format=json", timeout=5).read(10)
            return True
        except Exception:
            return False

    def _set_searx(self, text: str) -> None:
        self.after(0, lambda: self.searx_l.configure(text="SearXNG: " + text))

    def _ensure_searxng(self) -> None:
        if self._searx_up():
            return self._set_searx("up")
        try:
            if sh(["docker", "info"]).returncode != 0:
                self._set_searx("starting Docker Desktop...")
                if os.path.exists(DOCKER_EXE):
                    subprocess.Popen([DOCKER_EXE])
                for _ in range(40):
                    time.sleep(5)
                    if sh(["docker", "info"]).returncode == 0:
                        break
                else:
                    return self._set_searx("DOWN (Docker did not start; web search will fail)")
            self._set_searx("starting container...")
            if sh(["docker", "start", "searxng"]).returncode != 0:
                r = sh(["powershell", "-NoProfile", "-File", str(ROOT / "searxng" / "start.ps1")], 300)
                if r.returncode != 0:
                    return self._set_searx("DOWN (" + (r.stderr or r.stdout).strip()[-120:] + ")")
            for _ in range(20):
                if self._searx_up():
                    return self._set_searx("up")
                time.sleep(3)
            self._set_searx("DOWN (container started but JSON API not answering)")
        except Exception as exc:
            self._set_searx(f"DOWN ({exc})")

    # --- run control --------------------------------------------------------
    def _command(self) -> list[str]:
        m, v = self.mode.get(), {k: s.get().strip() for k, s in self.vars.items()}
        cmd = LITCRAWL + [m]
        if m in ("run", "score") and v["max_minutes"]:
            cmd += ["--max-minutes", v["max_minutes"]]
        if m == "auto":
            cmd += ["--discovery-minutes", v["disc"] or "20", "--scoring-minutes", v["score"] or "20"]
            if v["max_hours"]:
                cmd += ["--max-hours", v["max_hours"]]
        return cmd

    def start(self) -> None:
        if self.proc and self.proc.poll() is None:
            return
        try:
            cmd = self._command()
            float(self.vars["max_minutes"].get() or 0)
            float(self.vars["max_hours"].get() or 0)
        except ValueError:
            return self._log("Bad number in the options.")
        self.start_b.configure(state="disabled")
        self.pause_b.configure(state="normal")
        self.kill_b.configure(state="normal")
        self.state_l.configure(text=f"Running: {self.mode.get()}")
        threading.Thread(target=self._run_chain, args=(cmd,), daemon=True).start()

    def _run_chain(self, cmd: list[str]) -> None:
        for step in (LITCRAWL + ["init"], cmd):  # init is idempotent: queues any new queries
            self._log(f"$ {' '.join(step[2:])}")
            self.proc = subprocess.Popen(step, cwd=ROOT, env=ENV, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                         text=True, encoding="utf-8", errors="replace", creationflags=NEW_GROUP)
            for line in self.proc.stdout:
                self._log(line.rstrip())
            code = self.proc.wait()
            if self.paused or code not in (0,):
                self._log(f"[exit {code}]")
                break
        self.paused = False
        self.after(0, self._finished)

    paused = False

    def _finished(self) -> None:
        self.start_b.configure(state="normal")
        self.pause_b.configure(state="disabled")
        self.kill_b.configure(state="disabled")
        self.state_l.configure(text="Idle (progress saved; Start resumes)")

    def pause(self) -> None:
        if self.proc and self.proc.poll() is None:
            self.paused = True
            self.state_l.configure(text="Pausing: finishing the current job...")
            self.proc.send_signal(signal.CTRL_BREAK_EVENT)

    def force(self) -> None:
        if self.proc and self.proc.poll() is None:
            self.paused = True
            self.proc.terminate()  # safe: interrupted job is reset to pending on next start

    # --- viewer -------------------------------------------------------------
    def open_viewer(self) -> None:
        if not (self.viewer and self.viewer.poll() is None):
            self.viewer = subprocess.Popen(LITCRAWL + ["web"], cwd=ROOT, env=ENV, creationflags=NEW_GROUP,
                                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            time.sleep(3)
        webbrowser.open(VIEWER_URL)

    def stop_viewer(self) -> None:
        if self.viewer and self.viewer.poll() is None:
            self.viewer.terminate()

    def _close(self) -> None:
        if self.proc and self.proc.poll() is None:
            self.pause()
            self.after(100, lambda: None)
            try:
                self.proc.wait(timeout=120)
            except subprocess.TimeoutExpired:
                self.proc.terminate()
        self.stop_viewer()
        self.destroy()


if __name__ == "__main__":
    App().mainloop()
