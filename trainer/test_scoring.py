import unittest

from scoring import score


class Scoring(unittest.TestCase):
    def check(self, compare, answer, approved, expected):
        self.assertAlmostEqual(score(compare, [answer], [approved]), expected)

    def test_whole_ignores_case_and_spacing_only(self):
        self.check("whole", " Yes,  covered.\n", "yes, covered.", 1)
        self.check("whole", "Yes", "yes, covered.", 0)

    def test_sentence_reads_up_to_the_first_stop(self):
        self.check("sentence", "Queue: Motor. Reason: a", "Queue: Motor. Reason: b", 1)
        self.check("sentence", "Queue: Motor\nReason: a", "Queue: Motor.", 1)
        self.check("sentence", "Pay 2.50 now. Ok", "Pay 2.75 now. Ok", 0)

    def test_json_counts_missing_and_invented_fields(self):
        self.check("json", '{"a":1,"b":2}', '{"a":1,"b":3}', 0.5)
        self.check("json", '{"a":1,"x":1}', '{"a":1}', 0.5)
        self.check("json", '{"a":null}', '{"b":1}', 0)
        self.check("json", "{", '{"a":1}', 0)


if __name__ == "__main__":
    unittest.main()
