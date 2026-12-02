# BrainSim
Interactive neurosurgical planning simulator: real-time cortex deformation with Position-Based Dynamics, a microscope-style surgical camera, and tumour-to-cortex distance visualisation.

## Run

```
cd app
npm install
npm run dev
```

http://localhost:5173/sim.html

## Data

```
python tools/make_patch.py --source app/public/data/ernie/1002_gray_matter.ply --entry -30 10 65 --patch-radius 22
python tools/check_data.py
```
