"""Measure the shipped JavaScript scanner against untouched test seeds."""
import base64
import json
import subprocess
from collections import Counter
from train import page, W, H

program = """
import { createInterface } from 'node:readline'
import { scanPixels } from './src/scan.js'
for await (const line of createInterface({ input: process.stdin })) {
  const [w,h,pixels] = JSON.parse(line)
  console.log(JSON.stringify(scanPixels(Buffer.from(pixels,'base64'),w,h)))
}
"""
engine = subprocess.Popen(['node', '--input-type=module', '-e', program],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
try:
    for edited in [False, True]:
        results = Counter()
        for seed in range(6800, 6900):
            img, (left, top, right, bottom) = page(seed, edited)
            payload = [W,H,base64.b64encode(img.tobytes()).decode()]
            engine.stdin.write(json.dumps(payload) + '\n')
            engine.stdin.flush()
            value = json.loads(engine.stdout.readline())
            results[value['status']] += 1
            if value.get('band'):
                results['texture and band'] += 1
            if edited and value['status'] == 'flag':
                x, y = W * value['x']/100, H * value['y']/100
                if left <= x <= right and top <= y <= bottom:
                    results['center inside field'] += 1
        print('Edited' if edited else 'Unmodified', dict(results), flush=True)
finally:
    engine.stdin.close()
    engine.wait()
