"""STATUS.md for a batch of edits: what's done, what's next, when it should finish, and what needs a person."""
import time
from pathlib import Path


class Status:
    def __init__(self, work, jobs):
        self.file, self.t0 = Path(work) / "STATUS.md", time.time()
        self.jobs = {j: {"state": "waiting", "note": ""} for j in jobs}
        self.save()

    def start(self, job):
        self.jobs[job] = {"state": "working", "note": "", "t": time.time()}; self.save()

    def done(self, job, note="", needs="", failed=False):
        j = self.jobs[job]
        self.jobs[job] = {"state": "FAILED" if failed else "done", "note": note, "needs": needs, "took": time.time() - j.get("t", time.time())}
        self.save()

    def save(self):
        J = self.jobs; took = [j["took"] for j in J.values() if "took" in j and j["state"] == "done"]
        left = [k for k, j in J.items() if j["state"] in ("waiting", "working")]
        clock = lambda s: time.strftime("%H:%M", time.localtime(s))  # noqa: E731
        L = [f"# Progress: {len(J) - len(left)} of {len(J)} finished", f"Updated {clock(time.time())}. Started {clock(self.t0)}."]
        if left and took:  # only from what this batch has really taken so far
            each = sum(took) / len(took)
            now = next((time.time() - j["t"] for j in J.values() if j["state"] == "working"), 0)
            L.append(f"About {each / 60:.1f} min each so far, so expect the rest by {clock(time.time() + max(each * len(left) - now, 0))}.")
        elif left:
            L.append("No finish time yet: it comes from how long the first one takes.")
        L += [""] + [f"- [{'x' if j['state'] == 'done' else ' '}] {k}: {j['state']}{', ' + j['note'] if j['note'] else ''}" for k, j in J.items()]
        needs = [f"- {k}: {j['needs']}" for k, j in J.items() if j.get("needs")]
        if needs:
            L += ["", "Needs a person:"] + needs
        tmp = self.file.with_suffix(".tmp"); tmp.write_text("\n".join(L) + "\n", encoding="utf8"); tmp.replace(self.file)
