using Foundation;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

sealed partial class SongBridge
{
#if IOS_SIMULATOR
    const string PreviewPlanKey = "SimulatorProEnabled";
    bool proActive => NSUserDefaults.StandardUserDefaults.BoolForKey(PreviewPlanKey);

    void SetPreviewPlan(bool enabled)
    {
        NSUserDefaults.StandardUserDefaults.SetBool(enabled, PreviewPlanKey);
        RefreshPlan();
    }

    public void StopPlans() { }
    Task<bool> HasPro() => Task.FromResult(proActive);
    void GLPlanCommand(int action) => RefreshPlan();

    public void RefreshPlan()
    {
        var enabled = proActive;
        Send("plan", new JsonObject { ["active"] = enabled ? "yearly" : "" });
        web?.EvaluateJavaScript($$"""
        (() => {
        const pro={{(enabled ? "true" : "false")}};
        const $=id=>document.getElementById(id);
        if (!$('planCurrent')) return;
        const send=action=>window.webkit.messageHandlers.songs.postMessage(JSON.stringify({action}));
        for(const id of ['planOptions','planManage','planRestore','planRetry']) $(id).hidden=true;
        $('planLabel').textContent=pro?'Pro':'Free';
        $('planCurrent').textContent='Preview · '+(pro?'Pro':'Free');
        $('planStatus').textContent='Preview only. No purchase or subscription.';
        if(!$('previewSwitch')){
          const button=document.createElement('button');
          button.id='previewSwitch';
          button.style.cssText='width:100%;min-height:48px;background:#2868ae;color:white;border:1px solid #75baff;border-radius:14px;font:inherit;font-weight:700;margin:8px 0';
          $('planCurrent').after(button);
        }
        $('previewSwitch').textContent=pro?'Switch to Free':'Switch to Pro';
        $('previewSwitch').onclick=()=>send(pro?'previewFree':'previewPro');
        window.firstMinute?.enableReplay();
        })()
        """, (_,_)=>{});
    }
#else
    [DllImport("__Internal")]
    static extern void GLPlanCommand(int action);
    readonly NSString planNotification = new("GLPlanState");
    NSObject? planObserver;
    TaskCompletionSource<bool>? importCheck;
    int requestId = 4;
    bool proActive;

    public void RefreshPlan()
    {
        planObserver ??= NSNotificationCenter.DefaultCenter.AddObserver(planNotification, notice => {
            if(notice.Object is not NSString text || JsonNode.Parse(text.ToString()) is not JsonObject state) return;
            proActive=(string?)state["active"] is "monthly" or "yearly";
            Send("plan",state);
            if ((int?)state["check"] == requestId)
                importCheck?.TrySetResult((string?)state["active"] is "monthly" or "yearly");
        });
        GLPlanCommand(0);
    }

    public void StopPlans()
    {
        if(planObserver!=null) NSNotificationCenter.DefaultCenter.RemoveObserver(planObserver);
        planObserver=null;
        importCheck?.TrySetCanceled();
    }

    async Task<bool> HasPro()
    {
        // Only a fresh native StoreKit result can authorize a new library entry.
        importCheck = new(TaskCreationOptions.RunContinuationsAsynchronously);
        try {
            GLPlanCommand(++requestId);
            return await importCheck.Task.WaitAsync(TimeSpan.FromSeconds(15));
        } catch(TimeoutException) {
            throw new IOException("Couldn’t check your subscription. Try again.");
        } finally { importCheck=null; }
    }
#endif
}
