"""
make_patch.py
Generates, from a cortex mesh (FreeSurfer fsaverage or any OBJ/PLY):
  - a synthetic tumour mesh placed below the cortex surface,
  - a cortex patch around the entry point,
  - the boundary vertices of the patch (to be pinned in the physics).

Usage (from the repository root):
  python tools/make_patch.py
  python tools/make_patch.py --source path/to/ernie_gm.obj --entry -30 10 60
"""

import argparse
import json
import os

import numpy as np
import trimesh
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree


def parse_args():
    p = argparse.ArgumentParser()
    p.add_argument("--source", default="fsaverage",
                   help="'fsaverage' or path to an OBJ/PLY brain mesh (mm)")
    p.add_argument("--mesh", default="fsaverage6",
                   help="fsaverage5 (lighter) or fsaverage6 (only for --source fsaverage)")
    p.add_argument("--entry", type=float, nargs=3, default=None,
                   help="approximate entry point x y z in mm "
                        "(default: [-40 -10 55] for fsaverage, top of the mesh for OBJ/PLY)")
    p.add_argument("--depth", type=float, default=22.0, help="starting depth of the tumour (mm)")
    p.add_argument("--max-extra-depth", type=float, default=14.0, help="how much deeper to search (mm)")
    p.add_argument("--tumour-radius", type=float, default=9.0, help="starting tumour radius (mm)")
    p.add_argument("--patch-radius", type=float, default=35.0, help="cortex patch radius (mm)")
    p.add_argument("--clearance", type=float, default=3.0,
                   help="minimum tumour-to-cortex distance (mm)")
    p.add_argument("--out", default="app/public/data", help="output folder")
    return p.parse_args()


def load_cortex(args):
    """Return the full cortex as a trimesh.Trimesh (units: mm)."""
    if args.source == "fsaverage":
        from nilearn import datasets, surface
        fs = datasets.fetch_surf_fsaverage(args.mesh)

        def load(path):
            v, f = surface.load_surf_mesh(path)
            return np.asarray(v, dtype=float), np.asarray(f, dtype=int)

        vl, fl = load(fs["pial_left"])
        vr, fr = load(fs["pial_right"])
        return trimesh.Trimesh(np.vstack([vl, vr]), np.vstack([fl, fr + len(vl)]), process=False)

    mesh = trimesh.load(args.source, process=False, force="mesh")
    return trimesh.Trimesh(np.asarray(mesh.vertices, float), np.asarray(mesh.faces, int), process=False)


def largest_component(mesh):
    """Keep only the largest connected component of a mesh (removes isolated islands)."""
    n = len(mesh.vertices)
    f = mesh.faces
    rows = np.concatenate([f[:, 0], f[:, 1], f[:, 2]])
    cols = np.concatenate([f[:, 1], f[:, 2], f[:, 0]])
    adj = coo_matrix((np.ones(len(rows)), (rows, cols)), shape=(n, n))
    _, labels = connected_components(adj, directed=False)
    biggest = np.argmax(np.bincount(labels))
    keep = labels[f[:, 0]] == biggest
    out = trimesh.Trimesh(mesh.vertices, f[keep], process=False)
    out.remove_unreferenced_vertices()
    return out


def make_tumour(centre, radius):
    """Deformed icosphere: smooth bumps + slight ellipsoidal stretch."""
    t = trimesh.creation.icosphere(subdivisions=3, radius=radius)
    v = t.vertices
    bumps = 1 + 0.15 * np.sin(0.6 * v[:, 0] + 1) * np.sin(0.6 * v[:, 1] + 2) * np.sin(0.6 * v[:, 2])
    t.vertices = v * bumps[:, None] * np.array([1.0, 1.2, 0.9]) + centre
    return t


def main():
    args = parse_args()
    os.makedirs(args.out, exist_ok=True)

    # --- 1. Load the full cortex ---
    cortex = load_cortex(args)
    tree = cKDTree(cortex.vertices)
    print(f"Full cortex: {len(cortex.vertices)} vertices, {len(cortex.faces)} triangles")
    print(f"Bounds (mm): min {cortex.bounds[0].round(0)}, max {cortex.bounds[1].round(0)}")

    # --- 2. Entry point and inward direction ---
    if args.entry is not None:
        entry_target = np.array(args.entry)
    elif args.source == "fsaverage":
        entry_target = np.array([-40.0, -10.0, 55.0])
    else:
        entry_target = cortex.vertices[np.argmax(cortex.vertices[:, 2])]  # top of the head

    _, entry_idx = tree.query(entry_target)
    entry = cortex.vertices[entry_idx]

    near = tree.query_ball_point(entry, r=8.0)
    normal_out = cortex.vertex_normals[near].mean(axis=0)
    normal_out /= np.linalg.norm(normal_out)
    normal_in = -normal_out

    # Make sure "inward" really points towards the middle of the brain
    if np.dot(normal_in, cortex.vertices.mean(axis=0) - entry) < 0:
        normal_in = -normal_in
    print(f"Entry point: {entry.round(1)} mm")

    # --- 3. Tumour: search for a position with enough clearance (vs the FULL cortex) ---
    tumour, tumour_centre, found = None, None, None
    for radius in np.arange(args.tumour_radius, 3.9, -1.0):  # largest tumour first
        for depth in np.arange(args.depth, args.depth + args.max_extra_depth + 0.1, 1.0):
            centre = entry + normal_in * depth
            candidate = make_tumour(centre, radius)
            d_full, _ = tree.query(candidate.vertices)
            if d_full.min() >= args.clearance:
                tumour, tumour_centre, found = candidate, centre, (radius, depth, d_full.min())
                break
        if tumour is not None:
            break
    if tumour is None:
        raise RuntimeError("No safe tumour position found. Try another --entry.")
    print(f"Tumour placed: radius {found[0]:.0f} mm, depth {found[1]:.0f} mm, "
          f"clearance {found[2]:.1f} mm")

    # --- 4. Cortex patch: triangles whose centre is within the patch radius ---
    face_centres = cortex.vertices[cortex.faces].mean(axis=1)
    in_patch = np.linalg.norm(face_centres - entry, axis=1) <= args.patch_radius
    patch = trimesh.Trimesh(cortex.vertices, cortex.faces[in_patch], process=False)
    patch.remove_unreferenced_vertices()
    patch = largest_component(patch)

    # --- 5. Boundary vertices: edges that belong to exactly one triangle ---
    edges = np.sort(patch.edges, axis=1)
    unique_edges, counts = np.unique(edges, axis=0, return_counts=True)
    boundary = np.unique(unique_edges[counts == 1].ravel())

    # --- 6. Export ---
    tumour.export(os.path.join(args.out, "tumor.obj"))
    patch.export(os.path.join(args.out, "cortex_patch.obj"))

    # Indexed data for the physics (same vertex order as cortex_patch.obj)
    with open(os.path.join(args.out, "cortex_patch.json"), "w") as f:
        json.dump({"vertices": np.asarray(patch.vertices).round(4).ravel().tolist(),
                   "faces": np.asarray(patch.faces).ravel().tolist()}, f)

    with open(os.path.join(args.out, "patch_boundary.json"), "w") as f:
        json.dump({"boundary_vertices": boundary.tolist(),                 # indices to pin
                   "boundary_positions": np.asarray(patch.vertices[boundary]).round(4).ravel().tolist(),
                   "n_vertices": int(len(patch.vertices)),
                   "entry": entry.tolist(),
                   "tumour_centre": np.asarray(tumour_centre).tolist(),
                   "units": "mm"}, f)

    # --- 7. Report ---
    d_patch, _ = cKDTree(patch.vertices).query(tumour.vertices)
    print(f"Patch: {len(patch.vertices)} vertices, {len(patch.faces)} triangles")
    print(f"Boundary vertices (to pin): {len(boundary)}")
    print(f"Tumour-to-patch distance: min {d_patch.min():.1f} mm, max {d_patch.max():.1f} mm")
    print(f"Files written to: {os.path.abspath(args.out)}")


if __name__ == "__main__":
    main()