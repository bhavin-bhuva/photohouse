import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from utils.similarity import max_cosine_over_queries

queries = np.eye(2)
scores = max_cosine_over_queries(queries, np.array([[0, 1], [2, 0], [0, 0]]))
assert scores.shape == (3,)
np.testing.assert_allclose(scores, [1, 1, 0])
assert max_cosine_over_queries(queries, np.empty((0, 2))).shape == (0,)
