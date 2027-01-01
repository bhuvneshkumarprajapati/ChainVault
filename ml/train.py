"""Rebuild the local scan model from synthetic pages only. Run at the repository root."""
from pathlib import Path
from io import BytesIO
import base64, json, subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from sklearn.ensemble import GradientBoostingClassifier

FONTS = '/usr/share/fonts/truetype/dejavu/DejaVu'
W, H = 432, 336
Y, X = np.mgrid[0:H, 0:W].astype('float32')
def page(seed, edit):
    rng = np.random.default_rng(seed)
    pick = rng.choice
    rand = rng.uniform
    paper = rand(213, 254) + X * rand(-.04, .04) + Y * rand(-.04, .04)
    paper += rand(0, 4) * np.sin(X / rand(32, 140))
    noise = rand(2, 12)
    if seed % 9 == 1:
        noise *= .22
    paper += rng.normal(0, noise, paper.shape)
    img = Image.fromarray(np.clip(paper, 0, 255).astype('uint8'))
    def font(n):
        return ImageFont.truetype(FONTS + pick(['Serif','Sans','SansMono','Sans-Bold']) + '.ttf', n)
    draw = ImageDraw.Draw(img)
    body = font(int(rng.integers(13,20)))
    draw.text((23,12),'SAMPLE  /  TRAINING',fill=65,font=font(21))
    draw.line((14,48,W-18,48),fill=95,width=2)
    keys = ['Code', 'Period', 'Index', 'Group', 'Total', 'Area', 'Record']
    ink = int(rand(10,112))
    for i,label in enumerate(keys):
        y = 62 + i*37
        draw.text((35,y),label,fill=ink,font=body)
        draw.text((176,y),str(rng.integers(1000000,999999999)),fill=ink,font=body)
        if seed%4 == 0: draw.line((35,y+26,380,y+26),fill=135)
    # Benign graphic elements, headers and shaded content before capture.
    if seed%3 == 0:
        draw.ellipse((326,87,401,162),outline=71,width=3)
        draw.text((339,110),'TEST',fill=82,font=font(14))
    if seed%7 == 1:
        draw.rectangle((10,248,150,282), fill=195)
        draw.text((35,251),'Sample',fill=61,font=body)
    img = img.filter(ImageFilter.GaussianBlur(rand(0, .85)))
    row = int(rng.integers(0, 6))
    left = int(rng.integers(158,174))
    top = 62 + 37*row - int(rng.integers(3,12))
    width, height = int(rng.integers(99,153)), int(rng.integers(28,45))
    box = (left,top,left+width,top+height)
    quality = int(rand(65,98))
    if edit:
        color = 255 if seed%2 else int(rand(213,249))
        sigma = 0 if seed%3 else noise*rand(.15,.5)
        new = Image.fromarray(np.clip(rng.normal(color,sigma,(height,width)),0,255).astype('uint8'))
        ImageDraw.Draw(new).text((7,4),str(rng.integers(100000,9999999)),font=font(int(rand(14,20))),fill=ink)
        img.paste(new, (left,top))
    if seed%4 != 2:
        buf = BytesIO()
        img.save(buf,format='JPEG',quality=quality)
        img = Image.open(buf).convert('L')
    return img, box

def data(start, count):
    pages = []
    # Each unmodified page is paired with a locally edited version.
    for i in range(count):
        seed, edit = start + i//2, bool(i%2)
        img,(l,t,r,b) = page(seed, edit)
        payload = [W,H,base64.b64encode(img.tobytes()).decode()]
        engine.stdin.write(json.dumps(payload)+'\n')
        engine.stdin.flush()
        arr = np.array(json.loads(engine.stdout.readline()))
        if len(arr) == 0:
            pages.append((np.empty((0,25)), edit))
            continue
        x,y = arr[:,0],arr[:,1]
        positive = edit & (x>=l+6) & (x<r-6) & (y>=t+8) & (y<b-8)
        near = edit & (x>l-18) & (x<r+18) & (y>t-18) & (y<b+18)
        pages.append((np.column_stack((arr, np.where(positive,1,np.where(near,-1,0)))),edit))
    return pages

def export(clf, threshold):
    trees = []
    for est in clf.estimators_.ravel():
        t = est.tree_
        tree = []
        for i in range(t.node_count):
            if t.children_left[i] < 0:
                tree.append([round(float(t.value[i,0,0]*clf.learning_rate),8)])
            else:
                tree.append([int(t.feature[i]),round(float(t.threshold[i]),8),int(t.children_left[i]),int(t.children_right[i])])
        trees.append(tree)
    model = dict(version='CV-Scan-1', bias=float(clf._raw_predict_init(np.zeros((1,23)))[0,0]),
                 threshold=threshold, trees=trees)
    Path('src/scan-model.json').write_text(json.dumps(model,separators=(',',':'))+'\n')

def score(clf, pages):
    scores = []
    for arr,edit in pages:
        high = 0
        if len(arr):
            p = clf.predict_proba(arr[:,2:-1])[:,1]
            for i in np.where(p>.4)[0]:
                near = np.max(np.abs(arr[:,:2]-arr[i,:2]),axis=1) <= 16
                near[i] = False
                high = max(high,min(p[i],p[near].max(initial=0)))
        scores.append((high,edit))
    return np.array(scores)

if __name__ == '__main__':
    engine = subprocess.Popen(['node','ml/extract.js'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    try:
        raw = np.vstack([a for a,_ in data(1000,640)])
        pos,neg = raw[raw[:,-1]==1],raw[raw[:,-1]==0]
        neg = np.random.default_rng(172).permutation(neg)[:len(pos)*14]
        print('Training windows',len(pos),len(neg),flush=True)
        train = np.vstack([pos,neg])
        clf = GradientBoostingClassifier(n_estimators=54,learning_rate=.12,max_depth=3,min_samples_leaf=12,random_state=42)
        clf.fit(train[:,2:-1],train[:,-1])
        dev = score(clf,data(3000,200))
        for threshold in [.5,.65,.75,.8,.85,.9,.95,.97]:
            print(threshold,[sum(dev[dev[:,1]==e,0]>=threshold) for e in [0,1]],flush=True)
        threshold = .85
        export(clf,threshold)
        test = score(clf,data(6800,200))
        print('Held-out flags (unaltered, edited)', [sum(test[test[:,1]==e,0]>=threshold) for e in [0,1]])
    finally:
        engine.stdin.close()
        engine.wait()
