"""OPTIONAL: Isolation Forest flags UNUSUAL model-observation pairs (a data-quality helper, not a forecast)."""
import pandas as pd
from sklearn.ensemble import IsolationForest
from config import PROC

m = pd.read_csv(PROC / "matched.csv")
m["err_temp"], m["err_sal"] = m["model_temp"] - m["obs_temp"], m["model_sal"] - m["obs_sal"]
X = m[["err_temp", "err_sal", "m_depth"]].dropna()                 # features: both errors + depth
iso = IsolationForest(contamination=0.03, random_state=42)         # expect ~3% unusual points
X = X.assign(flag=iso.fit_predict(X))                              # -1 = unusual, 1 = normal
m.loc[X.index, "anomaly"] = X["flag"] == -1
print(m[m["anomaly"] == True][["profile_id", "m_depth", "err_temp", "err_sal"]])
m.to_csv(PROC / "matched_with_anomalies.csv", index=False)
