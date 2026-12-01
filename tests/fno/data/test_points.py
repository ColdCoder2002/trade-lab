from backend.fno.data import points


def test_round_trip_and_merge() -> None:
    pts = [(1_700_000_000 + 300 * i, 10_000_000 + (i % 7) * 650) for i in range(500)]
    blob = points.encode(pts)
    assert points.decode(blob) == pts
    assert len(blob) < 500 * 4  # compressed well below 16 bytes a point
    assert points.decode(points.encode([])) == []
    assert points.merge([(1, 5), (2, 6)], [(2, 7), (3, 8)]) == [(1, 5), (2, 7), (3, 8)]
