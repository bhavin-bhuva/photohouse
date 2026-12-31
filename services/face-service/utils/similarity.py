"""
Vectorised embedding maths for /search, /cluster and /cull/cluster-bursts.

Everything works on float32 numpy arrays; no Python loop runs over all pairs of
faces. Memory stays O(chunk x N + edges) instead of a full N x N matrix.
"""

import random

import numpy as np

# Rows of the similarity matrix computed at once while collecting neighbours:
# 1024 x N float32 = 20 MB at N = 5000.
_CHUNK_ROWS = 1024


def l2_normalize(m: np.ndarray) -> np.ndarray:
    """Row-normalise an (N, D) matrix; all-zero rows stay zero (similarity 0)."""
    m = np.asarray(m, dtype=np.float32)
    norms = np.linalg.norm(m, axis=1, keepdims=True)
    return m / np.where(norms > 0, norms, 1.0)


def cosine_to_many(query: np.ndarray, candidates: np.ndarray) -> np.ndarray:
    """Cosine similarity of one (D,) vector against (N, D) rows -> (N,)."""
    if candidates.shape[0] == 0:
        return np.zeros(0, dtype=np.float32)
    q = l2_normalize(np.asarray(query, dtype=np.float32).reshape(1, -1))[0]
    return l2_normalize(candidates) @ q


def neighbour_lists(
    emb_normed: np.ndarray, threshold: float
) -> list[tuple[np.ndarray, np.ndarray]]:
    """
    For each row i: (indices j != i with similarity > threshold, those similarities).
    Computed in row chunks so the full N x N matrix is never held in memory.
    """
    n = emb_normed.shape[0]
    out: list[tuple[np.ndarray, np.ndarray]] = []
    for start in range(0, n, _CHUNK_ROWS):
        block = emb_normed[start : start + _CHUNK_ROWS] @ emb_normed.T  # (rows, N)
        for r in range(block.shape[0]):
            i = start + r
            row = block[r]
            idx = np.flatnonzero(row > threshold)
            idx = idx[idx != i]
            out.append((idx, row[idx]))
    return out


def chinese_whispers(
    neighbours: list[tuple[np.ndarray, np.ndarray]],
    iterations: int = 20,
) -> np.ndarray:
    """
    Chinese Whispers label propagation over a sparse weighted graph.
    Each node takes the label with the largest summed edge weight among its
    neighbours; stops early once a full pass changes nothing.
    Returns one integer label per node (equal label = same cluster).
    """
    n = len(neighbours)
    labels = np.arange(n)
    order = list(range(n))
    for _ in range(iterations):
        random.shuffle(order)
        changed = False
        for i in order:
            idx, w = neighbours[i]
            if idx.size == 0:
                continue
            uniq, inv = np.unique(labels[idx], return_inverse=True)
            best = uniq[int(np.argmax(np.bincount(inv, weights=w)))]
            if best != labels[i]:
                labels[i] = best
                changed = True
        if not changed:
            break
    return labels


def most_central(emb_normed: np.ndarray) -> int:
    """
    Index (within the given rows) of the vector with the highest average
    cosine similarity to all the others. A single row returns 0.
    """
    k = emb_normed.shape[0]
    if k <= 1:
        return 0
    sim = emb_normed @ emb_normed.T
    avg = (sim.sum(axis=1) - np.diag(sim)) / (k - 1)
    return int(np.argmax(avg))


def max_cosine_over_queries(queries: np.ndarray, candidates: np.ndarray) -> np.ndarray:
    """Return each candidate's best cosine across the retained angles."""
    if not len(candidates):
        return np.zeros(0, dtype=np.float32)
    return (l2_normalize(candidates) @ l2_normalize(queries).T).max(axis=1)


def consistent_queries(embeddings: np.ndarray, detection_scores: list[float]) -> np.ndarray:
    """Keep frames agreeing with the most-supported face, breaking ties by confidence."""
    normalized = l2_normalize(embeddings)
    agrees = normalized @ normalized.T >= 0.3
    np.fill_diagonal(agrees, True)
    support = agrees.sum(axis=1)
    anchor = max(range(len(embeddings)), key=lambda i: (support[i], detection_scores[i]))
    return embeddings[agrees[anchor]]
