"""G. Graphs: Matplotlib PNG panel + interactive Plotly HTML files."""
import matplotlib; matplotlib.use("Agg")                       # draw to files, no window needed
import matplotlib.pyplot as plt, plotly.graph_objects as go
from config import FIG, TAG

SPECS = (("temp", "degC", "Temperature"), ("sal", "PSU", "Salinity"))

def make_all(m):                       # m = matched table from compare.run (has err_*, level)
    FIG.mkdir(parents=True, exist_ok=True)
    prof = m.groupby("level")[["obs_temp", "model_temp", "obs_sal", "model_sal"]].mean().reset_index()
    fig, ax = plt.subplots(3, 2, figsize=(10, 13)); fig.suptitle("Model vs Argo" + TAG)
    for j, (k, u, name) in enumerate(SPECS):
        o, p = f"obs_{k}", f"model_{k}"
        d = m.dropna(subset=[o, p])
        if d.empty: continue
        lim = [min(d[o].min(), d[p].min()), max(d[o].max(), d[p].max())]
        err = d[p] - d[o]
        # row 1: model vs observed scatter; points on the dashed 1:1 line = perfect agreement
        ax[0, j].scatter(d[o], d[p], s=10, alpha=.6); ax[0, j].plot(lim, lim, "k--")
        ax[0, j].set(title=f"{name}: model vs observed", xlabel=f"Argo ({u})", ylabel=f"Model ({u})")
        # row 2: mean profile, depth increasing downwards
        ax[1, j].plot(prof[o], prof["level"], "o-", label="Argo"); ax[1, j].plot(prof[p], prof["level"], "s--", label="Model")
        ax[1, j].invert_yaxis(); ax[1, j].legend(); ax[1, j].set(title=f"{name} vs depth", xlabel=u, ylabel="Depth (m)")
        # row 3: histogram of errors (model - observed); centre near 0 = small bias
        ax[2, j].hist(err, bins=25); ax[2, j].axvline(0, color="k"); ax[2, j].set(title=f"{name} error distribution", xlabel=f"model - Argo ({u})")
        # --- Plotly (interactive HTML) versions of the same three graphs ---
        f1 = go.Figure([go.Scatter(x=d[o], y=d[p], mode="markers", name="pairs"),
                        go.Scatter(x=lim, y=lim, mode="lines", name="1:1")])
        f1.update_layout(title=f"{name}: model vs observed" + TAG, xaxis_title=f"Argo ({u})", yaxis_title=f"Model ({u})")
        f2 = go.Figure([go.Scatter(x=prof[o], y=prof["level"], mode="lines+markers", name="Argo"),
                        go.Scatter(x=prof[p], y=prof["level"], mode="lines+markers", name="Model")])
        f2.update_layout(title=f"{name} vs depth" + TAG, xaxis_title=u, yaxis_title="Depth (m)", yaxis_autorange="reversed")
        f3 = go.Figure(go.Histogram(x=err, nbinsx=25)); f3.update_layout(title=f"{name} error (model - Argo)" + TAG)
        for tag, f in (("scatter", f1), ("profile", f2), ("error_hist", f3)): f.write_html(FIG / f"{k}_{tag}.html")
    fig.tight_layout(); fig.savefig(FIG / "comparison_panel.png", dpi=130); plt.close(fig)
