#!/usr/bin/env python3
"""Roda uma missão de ponta a ponta contra o laboratório simulado.

Uso:
  python3 lab/demo.py [--host canary-01] [--steps 3] [--mode execute] [--dry-run]
  python3 lab/demo.py --autonomous [--generated 3] [--host ""]

Lê o endereço do CyclOps de CYCLOPS_LAB_PORT (padrão 8080) e as credenciais
de CYCLOPS_LAB_ADMIN_USER / CYCLOPS_LAB_ADMIN_PASSWORD.
"""
import argparse
import http.cookiejar
import json
import os
import sys
import time
import urllib.error
import urllib.request

BASE = f"http://127.0.0.1:{os.environ.get('CYCLOPS_LAB_PORT', '8080')}/api/v1"
OAEV = f"http://127.0.0.1:{os.environ.get('CYCLOPS_LAB_OPENAEV_PORT', '18080')}"
USER = os.environ.get("CYCLOPS_LAB_ADMIN_USER", "admin")
PASSWORD = os.environ.get("CYCLOPS_LAB_ADMIN_PASSWORD", "cyclops-lab-admin-2026")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="canary-01")
    ap.add_argument("--steps", type=int, default=3)
    ap.add_argument("--mode", default="execute", choices=["execute", "measure"])
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--autonomous", action="store_true", help="missão autônoma: o LLM pode criar e executar novos injects nos canários")
    ap.add_argument("--generated", type=int, default=3, help="máximo de injects gerados no modo autônomo")
    ap.add_argument("--max-blast", default="medium", choices=["low", "medium", "high"])
    ap.add_argument("--goal", default=None)
    ap.add_argument("--poll", type=float, default=2.0)
    ap.add_argument("--timeout", type=int, default=300)
    args = ap.parse_args()
    if args.goal is None:
        args.goal = ("Provar a detecção de técnicas de Discovery em um canário Linux; "
                     "criar um inject de comando seguro se o catálogo não cobrir"
                     if args.autonomous else
                     "Validar cobertura de detecção no host canário com injects aprovados")

    cj = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))

    def call(method, url, body=None, timeout=60):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, method=method,
                                     headers={"Content-Type": "application/json"})
        try:
            with opener.open(req, timeout=timeout) as resp:
                raw = resp.read().decode()
                return resp.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            raw = e.read().decode()
            try:
                payload = json.loads(raw) if raw else None
            except json.JSONDecodeError:
                payload = raw
            return e.code, payload

    code, body = call("POST", BASE + "/auth/login", {"username": USER, "password": PASSWORD})
    if code != 200:
        print(f"login falhou: HTTP {code} {body}", file=sys.stderr)
        return 1
    print(f"login ok como {USER}")

    code, health = call("GET", BASE + "/settings/healthcheck")
    print("healthcheck:", json.dumps(health, ensure_ascii=False))
    code, llm = call("GET", BASE + "/settings/llm")
    if code == 200:
        print("planejador:", llm.get("planner"), "| modelo:", llm.get("model", "-"), "| fonte:", llm.get("source", "-"))

    payload = {
        "goal": args.goal,
        "target_host": args.host,
        "mode": args.mode,
        "dry_run": args.dry_run,
        "autonomous": args.autonomous,
        "budget": {
            "max_steps": args.steps,
            "max_planner_calls": max(2, args.steps * 3),
            "max_tokens": 100000,
            "max_duration_seconds": max(120, args.steps * 90),
            "max_blast_radius": args.max_blast if args.autonomous else ("medium" if args.max_blast == "high" else args.max_blast),
            # Miss/partial count as consecutive detection failures; the API
            # default is 2, which cuts a coverage run short after two gaps.
            "max_consecutive_failures": max(2, min(5, args.steps)),
            **({"max_generated_injects": args.generated} if args.autonomous else {}),
        },
    }
    code, res = call("POST", BASE + "/missions", payload)
    if code != 201:
        print(f"não iniciou missão: HTTP {code} {res}", file=sys.stderr)
        return 1
    mid = res["mission_id"]
    print(f"missão {mid} iniciada em {args.host or 'qualquer canário'} (modo={args.mode}, "
          f"dry_run={args.dry_run}, autônoma={args.autonomous})")

    deadline = time.time() + args.timeout
    mission = None
    steps = []
    gen_injects = []
    while time.time() < deadline:
        time.sleep(args.poll)
        code, data = call("GET", BASE + f"/missions/{mid}")
        if code != 200:
            print(f"erro consultando missão: HTTP {code} {data}", file=sys.stderr)
            return 1
        mission, steps = data["mission"], data.get("steps", [])
        gen_injects = data.get("injects", [])
        if mission["status"] not in ("pending", "running"):
            break
    if not mission:
        print("missão sem resposta", file=sys.stderr)
        return 1

    print(f"status da missão: {mission['status']}"
          + (f" (motivo: {mission.get('stop_reason')})" if mission.get("stop_reason") else ""))
    print("uso:", json.dumps(mission.get("usage", {}), ensure_ascii=False))
    for i, st in enumerate(steps, 1):
        print(f"  passo {i}: {st['action']} inject={st.get('inject_id') or '-'} outcome={st.get('outcome') or '-'}")
        if st.get("rationale"):
            print(f"    rationale: {st['rationale'][:160]}")
        cid = st.get("campaign_id")
        if not cid:
            continue
        code, detail = call("GET", BASE + f"/campaigns/{cid}")
        if code != 200:
            continue
        camp = detail.get("campaign", {})
        verdict = detail.get("verdict") or {}
        print(f"    campanha {cid[:8]} status={camp.get('status')} veredito={verdict.get('verdict') or camp.get('verdict')}")
        for g in detail.get("gaps", []):
            print(f"    lacuna: {g.get('gap_type')} — {g.get('description')}")
        for r in detail.get("sigma_rules", []):
            print(f"    sigma: [{r.get('status')}] {r.get('title')} ({r.get('id')})")
    for i in gen_injects:
        status = "revoked" if i.get("revoked") else ("auto-approved" if i.get("auto_approved") else "pending")
        print(f"  inject gerado {i.get('id')}: [{status}] {i.get('technique_id')} {i.get('platform')} "
              f"via {i.get('interpreter')} ({len(i.get('command') or '')} bytes)")
        if i.get("command"):
            print("    comando:", (i["command"].splitlines() or [""])[0][:160])

    # Estado do simulador (expectations respondidas e eventos gerados).
    try:
        req = urllib.request.Request(OAEV + "/__lab/state")
        with urllib.request.urlopen(req, timeout=5) as resp:
            state = json.loads(resp.read().decode())
        answered = sum(1 for e in state.get("expectations", []) if e.get("answered"))
        print(f"simlab: {len(state.get('atomics', []))} atomic testings, "
              f"{answered}/{len(state.get('expectations', []))} expectations respondidas, "
              f"{state.get('event_count', 0)} eventos no SIEM simulado")
    except Exception as exc:  # noqa: BLE001
        print(f"simlab indisponível: {exc}")

    code, usage = call("GET", BASE + "/llm/usage")
    if code == 200 and isinstance(usage, dict) and usage.get("summary"):
        print("llm usage:", json.dumps(usage["summary"], ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
