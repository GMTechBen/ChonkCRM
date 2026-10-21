"""A tiny deterministic OpenAI-compatible endpoint for local AI verification.

Implements just enough of the wire contract our adapter depends on:
  POST /v1/embeddings        -> deterministic 16-dim vectors (hashed from text)
  POST /v1/chat/completions  -> a canned, context-echoing assistant reply

No external deps — stdlib http.server only. NOT for production; it exists so we
can prove the whole AI pipeline (embed -> pgvector KNN -> chat) without a paid key.
"""
import hashlib
import json
import math
from http.server import BaseHTTPRequestHandler, HTTPServer

DIM = 16


def embed(text: str):
    """Deterministic pseudo-embedding: hash rolling windows into DIM buckets,
    then L2-normalize. Similar strings land near each other, which is enough for
    a smoke test of semantic ranking."""
    vec = [0.0] * DIM
    t = (text or "").lower()
    for i, ch in enumerate(t):
        h = int(hashlib.md5(f"{ch}{i % 3}".encode()).hexdigest(), 16)
        vec[h % DIM] += 1.0
    # incorporate whole-token signal so distinct topics separate
    for tok in t.split():
        h = int(hashlib.md5(tok.encode()).hexdigest(), 16)
        vec[h % DIM] += 2.0
    norm = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [x / norm for x in vec]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # quiet

    def _json(self, code, payload):
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length) if length else b"{}"
        try:
            req = json.loads(raw)
        except Exception:
            req = {}

        if self.path.endswith("/embeddings"):
            inp = req.get("input", [])
            if isinstance(inp, str):
                inp = [inp]
            data = [{"object": "embedding", "index": i, "embedding": embed(t)}
                    for i, t in enumerate(inp)]
            self._json(200, {"object": "list", "data": data,
                             "model": req.get("model", "fake-embed")})
            return

        if self.path.endswith("/chat/completions"):
            msgs = req.get("messages", [])
            user = next((m["content"] for m in reversed(msgs)
                         if m.get("role") == "user"), "")
            sys = next((m["content"] for m in msgs
                        if m.get("role") == "system"), "")
            if "Subject:" in sys or "first line 'Subject:" in sys:
                reply = ("Subject: Thanks for powering our trails\n\n"
                         "Hi there,\n\nYour support means the world to Chonk "
                         "Cat Collective. Thanks to donors like you, our "
                         "crews keep building and maintaining the trails we all "
                         "love. We'd love to keep you in the loop on what's next.\n\n"
                         "With gratitude,\nThe Chonk Team\n\n"
                         f"[fake-ai draft based on: {user[:80]}]")
            else:
                reply = ("- Engaged supporter based on the brief provided.\n"
                         "- Giving history suggests strong affinity.\n"
                         "Recommended next action: send a personal thank-you and "
                         "invite to the next chapter adoption event.\n"
                         f"[fake-ai reply; context chars={len(user)}]")
            self._json(200, {
                "id": "chatcmpl-fake",
                "object": "chat.completion",
                "choices": [{"index": 0, "finish_reason": "stop",
                             "message": {"role": "assistant", "content": reply}}],
                "model": req.get("model", "fake-chat"),
            })
            return

        self._json(404, {"error": {"message": "not found"}})


if __name__ == "__main__":
    HTTPServer(("0.0.0.0", 8000), Handler).serve_forever()
