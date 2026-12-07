"""Train the transaction classifier from labelled statements.

    python -m docintel train ../gen_train

Reads every *_truth.json (description, direction, category), fits TF-IDF on
character 2-5 grams + logistic regression, and writes the weights as JSON to
docintel/models/txn_classifier.json. JSON instead of pickle: anyone can open
it, and loading it cannot run code.
"""

from __future__ import annotations

import glob
import json
import os

from .txn_classify import TREATMENT, normalize


def load_examples(dirs: list[str]) -> tuple[list[str], list[str]]:
    X, y = [], []
    for d in dirs:
        for path in glob.glob(os.path.join(d, "*_truth.json")):
            for t in json.load(open(path))["transactions"]:
                if t["category"] not in TREATMENT:
                    continue
                X.append(f"{t['direction'].upper()} {normalize(t['description'])}")
                y.append(t["category"])
    return X, y


def train(dirs: list[str]) -> dict:
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import LogisticRegression

    X, y = load_examples(dirs)
    vec = TfidfVectorizer(analyzer="char", ngram_range=(2, 5), sublinear_tf=True, min_df=2, lowercase=False)
    M = vec.fit_transform([f" {x} " for x in X])
    clf = LogisticRegression(max_iter=2000, C=4.0)
    clf.fit(M, y)
    model = {
        "trained_on": dirs,
        "examples": len(X),
        "ngram_min": 2,
        "ngram_max": 5,
        "classes": list(clf.classes_),
        "vocab": {k: int(v) for k, v in vec.vocabulary_.items()},
        "idf": [float(x) for x in vec.idf_],
        "coef": [[round(float(c), 5) for c in row] for row in clf.coef_],
        "intercept": [float(b) for b in clf.intercept_],
    }
    out = os.path.join(os.path.dirname(__file__), "models", "txn_classifier.json")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w") as f:
        json.dump(model, f)
    print(f"trained on {len(X)} rows, {len(model['classes'])} classes, vocab {len(model['vocab'])} -> {out}")
    return model
