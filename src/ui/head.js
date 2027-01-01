export const HEAD = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>پنل VLESS</title>
<style>
  :root { --bg:#0b1020; --card:#141a2e; --line:#26304d; --text:#e8ecf8; --muted:#93a0c0; --accent:#4f8cff; --ok:#22c55e; --bad:#ef4444; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif; background:var(--bg); color:var(--text); }
  .wrap { max-width:980px; margin:0 auto; padding:20px 14px 60px; }
  h1 { font-size:20px; margin:0; }
  h2 { font-size:15px; margin:0 0 12px; color:var(--muted); font-weight:600; }
  .top { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:18px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:16px; margin-bottom:16px; }
  label { display:block; font-size:12px; color:var(--muted); margin:0 0 5px; }
  input, button, select { font-family:inherit; font-size:14px; }
  input[type=text], input[type=password], input[type=number], select { width:100%; padding:9px 11px; border-radius:9px; border:1px solid var(--line); background:#0e1428; color:var(--text); outline:none; }
  input[type=file] { font-size:12px; color:var(--muted); max-width:100%; }
  input:focus { border-color:var(--accent); }
  .grid { display:grid; gap:12px; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); }
  .row { display:flex; gap:10px; align-items:end; flex-wrap:wrap; }
  .row > div { flex:1 1 160px; }
  button { cursor:pointer; border:0; border-radius:9px; padding:10px 14px; background:var(--accent); color:#fff; font-weight:700; }
  button:disabled { opacity:.5; cursor:default; }
  button.ghost { background:transparent; border:1px solid var(--line); color:var(--text); font-weight:600; }
  button.small { padding:6px 9px; font-size:12px; border-radius:7px; }
  button.danger { background:#3a1520; color:#ff9aa8; border:1px solid #6b2334; }
  .login { max-width:380px; margin:12vh auto 0; }
  .msg { font-size:13px; margin-top:10px; min-height:18px; }
  .msg.err { color:#ff8b9b; }
  .msg.ok { color:#7ee2a0; }
  .muted { color:var(--muted); font-size:12px; }
  .user { border:1px solid var(--line); border-radius:12px; padding:12px; margin-bottom:10px; background:#101630; }
  .user-head { display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap; align-items:center; }
  .uname { font-weight:800; font-size:15px; }
  .badge { font-size:11px; padding:2px 8px; border-radius:99px; border:1px solid var(--line); color:var(--muted); }
  .badge.on { color:#7ee2a0; border-color:#1d5b36; background:#0d2418; }
  .badge.off { color:#ff9aa8; border-color:#6b2334; background:#2a1018; }
  .bar { height:6px; border-radius:99px; background:#0a0f20; overflow:hidden; margin:8px 0 6px; }
  .bar > i { display:block; height:100%; background:var(--accent); }
  .meta { font-size:12px; color:var(--muted); line-height:1.9; word-break:break-all; direction:ltr; text-align:right; }
  .actions { display:flex; gap:6px; flex-wrap:wrap; margin-top:10px; }
  .hidden { display:none !important; }
  .subbox { margin-top:8px; padding:8px 10px; border-radius:8px; background:#0a0f20; border:1px dashed var(--line); font-size:11px; direction:ltr; overflow:auto; white-space:nowrap; }
</style>
</head>
<body>
`;
