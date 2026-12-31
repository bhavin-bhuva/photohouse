import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from utils.similarity import consistent_queries, max_cosine_over_queries

queries = np.eye(2)
scores = max_cosine_over_queries(queries, np.array([[0, 1], [2, 0], [0, 0]]))
assert scores.shape == (3,)
np.testing.assert_allclose(scores, [1, 1, 0])
assert max_cosine_over_queries(queries, np.empty((0, 2))).shape == (0,)

# A clearer face belonging to a friend must not outweigh four agreeing selfies.
frames = np.array([[0, 1], [1, 0], [1, 0.1], [1, -0.1], [1, 0.2]])
kept = consistent_queries(frames, [0.99, 0.8, 0.7, 0.9, 0.85])
np.testing.assert_array_equal(kept, frames[1:])

# Equal support uses detection confidence, including when the second frame wins.
np.testing.assert_array_equal(consistent_queries(frames[:2], [0.7, 0.9]), frames[1:2])
