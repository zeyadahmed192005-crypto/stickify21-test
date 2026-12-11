from pathlib import Path
import os
import subprocess

ROOT = Path(__file__).resolve().parents[1]
NPM = "npm.cmd" if os.name == "nt" else "npm"
subprocess.run([NPM, "run", "build:css"], cwd=ROOT, check=True)
subprocess.run([NPM, "run", "images"], cwd=ROOT, check=True)
subprocess.run(["node", "scripts/build-site.mjs", "--out=production/site-assets", "--live=true"], cwd=ROOT, check=True)
