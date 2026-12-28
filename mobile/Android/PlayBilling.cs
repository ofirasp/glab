using Android.BillingClient.Api;
using System.Text.Json.Nodes;
using System.Globalization;

namespace GuitarLab.Mobile;

public sealed partial class MainActivity : IPurchasesUpdatedListener
{
    const string Prefix="com.ofirasp.guitarlab.pro.";
    const string Unavailable="Google Play is unavailable. Check your Play Store account and connection, then retry.";
    BillingClient? billing;
    volatile string activePlan="";
    bool HasPro=>activePlan.Length!=0;
    bool refreshing, checkout, refreshAgain, pendingPayment;
    record Plan(ProductDetails Product,string Token,string Price,long Micros,string Currency,bool Trial);
    readonly Dictionary<string,Plan> prices=new();

    void PublishPlan(string message="")
    {
        if(IsDestroyed)return;
        var month=prices.GetValueOrDefault("monthly");
        var year=prices.GetValueOrDefault("yearly");
        var saving=month!=null&&year!=null&&month.Currency==year.Currency?
            (int)Math.Floor(100m-100m*year.Micros/(12m*month.Micros)):0;
        string equivalent="";
        if(year!=null){
            try{
                var currency=Java.Util.Currency.GetInstance(year.Currency)!;
                var format=Java.Text.NumberFormat.CurrencyInstance!;
                format.Currency=currency;
                format.MinimumFractionDigits=format.MaximumFractionDigits=Math.Max(0,currency.DefaultFractionDigits);
                equivalent=format.Format(year.Micros/12000000d);
            }catch(System.Exception){ /* Keep the exact Play price if formatting is unavailable. */ }
        }
        Emit("plan",new JsonObject{
            ["active"]=activePlan,["loading"]=refreshing,["busy"]=checkout,
            ["monthly"]=month?.Price,["yearly"]=year?.Price,["savingPercent"]=saving,
            ["monthlyEquivalent"]=equivalent,["yearlyTrial"]=year?.Trial==true,["message"]=message
        });
    }

    void ReadOffers(IEnumerable<ProductDetails> products)
    {
        foreach(var product in products)
        foreach(var offer in product.GetSubscriptionOfferDetails()??[]){
            var period=offer.BasePlanId;
            if(period is not ("monthly" or "yearly")||product.ProductId!=Prefix+period)continue;
            var phases=offer.PricingPhases.PricingPhaseList;
            var trial=period=="yearly"&&offer.OfferId=="trial-7-days"&&phases.Count==2&&
                phases[0].PriceAmountMicros==0&&phases[0].BillingCycleCount==1&&
                phases[0].BillingPeriod is "P7D" or "P1W";
            if(!trial&&(offer.OfferId!=null||phases.Count!=1||prices.ContainsKey(period)))continue;
            var paid=phases.Last();
            if(paid.PriceAmountMicros<=0||paid.BillingPeriod!=(period=="monthly"?"P1M":"P1Y")||
                (int)paid.RecurrenceMode!=1)continue;
            prices[period]=new(product,offer.OfferToken!,paid.FormattedPrice!,paid.PriceAmountMicros,paid.PriceCurrencyCode!,trial);
        }
    }

    sealed class Connection : Java.Lang.Object, IBillingClientStateListener
    {
        public readonly TaskCompletionSource<BillingResult> Ready=new(TaskCreationOptions.RunContinuationsAsynchronously);
        public void OnBillingSetupFinished(BillingResult result)=>Ready.TrySetResult(result);
        public void OnBillingServiceDisconnected()=>Ready.TrySetCanceled();
    }

    static bool Success(BillingResult result)=>(int)result.ResponseCode==0;

    async void RefreshPlans(string action="planStatus")
    {
#if PHONE_PREVIEW
        if(PackageName=="com.ofirasp.guitarlab.preview"){
            var prefs=GetSharedPreferences("phone-preview",Android.Content.FileCreationMode.Private)!;
            if(action is "previewFree" or "previewPro")
                prefs.Edit()!.PutBoolean("pro",action=="previewPro")!.Apply();
            activePlan=prefs.GetBoolean("pro",false)?"yearly":"";
            PublishPlan();
            return;
        }
#endif
        if(refreshing){if(action=="updated")refreshAgain=true;return;}
        if(checkout||IsDestroyed)return;
        var buy=action switch {"planMonthly"=>"monthly","planYearly"=>"yearly",_=>""};
        var selected=prices.GetValueOrDefault(buy);
        refreshing=true;
        prices.Clear();
        PublishPlan();
        string message;
        try{
            message=await QueryPlay(action,buy,selected);
        }catch(System.Exception error){
            Android.Util.Log.Warn("GuitarLab","Billing unavailable: "+error.GetType().Name);
            prices.Clear();
            message=Unavailable;
        }
        refreshing=false;
        PublishPlan(message);
        if(refreshAgain){refreshAgain=false;RefreshPlans();}
    }

    async Task<string> QueryPlay(string action,string buy,Plan? selected)
    {
        billing??=BillingClient.NewBuilder(this).SetListener(this)
            .EnablePendingPurchases(PendingPurchasesParams.NewBuilder().EnableOneTimeProducts().Build())
            .Build();
        var timeout=TimeSpan.FromSeconds(15);
        if(!billing.IsReady){
            var connection=new Connection();
            billing.StartConnection(connection);
            if(!Success(await connection.Ready.Task.WaitAsync(timeout))){return Unavailable;}
        }
        var owned=await billing.QueryPurchasesAsync(QueryPurchasesParams.NewBuilder().SetProductType("subs").Build()).WaitAsync(timeout);
        if(!Success(owned.Result)){return Unavailable;}
        if(IsDestroyed)return "";
        string current="";
        pendingPayment=false;
        foreach(var purchase in owned.Purchases){
            if(purchase.PackageName!=PackageName||purchase.IsSuspended)continue;
            var id=purchase.Products.FirstOrDefault(p=>p==Prefix+"monthly"||p==Prefix+"yearly");
            if(id==null)continue;
            if((int)purchase.PurchaseState==2)pendingPayment=true;
            if((int)purchase.PurchaseState!=1)continue;
            current=id[Prefix.Length..];
            activePlan=current;
            if(!purchase.IsAcknowledged)
                if(!Success(await billing.AcknowledgePurchaseAsync(AcknowledgePurchaseParams.NewBuilder()
                    .SetPurchaseToken(purchase.PurchaseToken).Build()).WaitAsync(timeout))){return Unavailable;}
        }
        activePlan=current;
        if(HasPro)return action=="planRestore"?"Subscription restored.":"";
        if(pendingPayment){return "Payment pending. Pro unlocks after Google Play confirms payment.";}
        var requests=new[]{"monthly","yearly"}.Select(period=>QueryProductDetailsParams.Product.NewBuilder()
            .SetProductType("subs").SetProductId(Prefix+period).Build()).ToList();
        var details=await billing.QueryProductDetailsAsync(QueryProductDetailsParams.NewBuilder().SetProductList(requests).Build()).WaitAsync(timeout);
        if(!Success(details.Result)){return Unavailable;}
        ReadOffers(details.ProductDetails);
        if(action=="planRestore")return "No active subscription found for this Google Play account.";
        if(buy=="")return "";
        if(selected==null||!prices.TryGetValue(buy,out var fresh)||fresh.Trial!=selected.Trial||
            fresh.Price!=selected.Price||fresh.Currency!=selected.Currency){
            return "The offer changed. Review the updated plan before continuing.";
        }
        if(!foreground||IsDestroyed)return "";
        var item=BillingFlowParams.ProductDetailsParams.NewBuilder().SetProductDetails(fresh.Product).SetOfferToken(fresh.Token).Build();
        var flow=BillingFlowParams.NewBuilder().SetProductDetailsParamsList(new[]{item}).Build();
        var result=billing.LaunchBillingFlow(this,flow);
        if((int)result.ResponseCode==7)refreshAgain=true;
        else {if(!Success(result)){return Unavailable;}checkout=true;}
        return "";
    }

    public void OnPurchasesUpdated(BillingResult result,IList<Purchase>? purchases)
    {
        RunOnUiThread(()=>{
            if(IsDestroyed)return;
            checkout=false;
            if((int)result.ResponseCode is 0 or 7)RefreshPlans("updated");
            else PublishPlan((int)result.ResponseCode==1?"Purchase cancelled.":"Google Play couldn’t complete the purchase. Try again.");
        });
    }
}
