import subprocess
import re

print("=== Scanning Git History for Committed Secrets ===")

# 1. Check if any .env file was EVER committed
res_files = subprocess.run(['git', 'log', '--all', '--full-history', '--name-only', '--', '*.env', '**.env'], capture_output=True, text=True, errors='ignore')
committed_env_files = set()
for line in res_files.stdout.splitlines():
    line = line.strip()
    if line.endswith('.env'):
        committed_env_files.add(line)

print(f"Committed .env files in history: {list(committed_env_files)}")

# 2. Check for actual secrets in diffs
cmd = ['git', 'log', '--all', '-p', '--full-history']
p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors='ignore')

secret_patterns = [
    re.compile(r'(?i)^\+\s*(?:jwt_secret_key|secret_key|api_key|password|postgres_password|db_password)\s*[:=]\s*[\'"]?([^\s\'"]+)'),
    re.compile(r'(?i)^\+\s*.*(?:postgres(?:ql)?:\/\/[^:]+:([^@]+)@)'),
    re.compile(r'(?i)^\+\s*.*(?:KEYSTORE_PASSWORD|STORE_PASSWORD|KEY_PASSWORD)\s*[:=]\s*[\'"]?([^\s\'"]+)'),
]

findings = []
commit_id = "unknown"
for line in p.stdout:
    if line.startswith('commit '):
        commit_id = line.split()[1]
    if line.startswith('+') and not line.startswith('+++'):
        for pat in secret_patterns:
            m = pat.search(line)
            if m:
                val = m.group(1) if m.groups() else line
                # Ignore placeholders and tests
                if any(x in val for x in ['CHANGE_IN_PRODUCTION', 'test', 'example', 'secret', 'password123', '***', 'localhost']):
                    continue
                findings.append((commit_id, line.strip()))

p.wait()

print(f"Total potential hardcoded secrets found: {len(findings)}")
for cid, line in findings:
    print(f"[{cid[:8]}] {line[:100]}")
