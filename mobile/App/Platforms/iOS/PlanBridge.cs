using Foundation;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

sealed partial class SongBridge
{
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
}
