using Android.App;
using Android.Widget;
using System.Globalization;
using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

public sealed partial class MainActivity
{
    bool checkingAdult;
    string uiLanguage = "en";
    JsonObject? safetyLabels;

    string SafetyLabel(string english)
    {
        if (uiLanguage == "en") return english;
        if (safetyLabels == null) {
            try {
                using var stream = Assets!.Open($"wwwroot/safety-{uiLanguage}.json");
                safetyLabels = JsonNode.Parse(stream)!.AsObject();
            } catch (Exception) { safetyLabels = new JsonObject(); }
        }
        return safetyLabels[english]?.GetValue<string>() ?? english;
    }


    static void FormatBirthDate(EditText field)
    {
        // Allow separators in the displayed text while requesting a digits-only keypad.
        field.KeyListener = Android.Text.Method.DigitsKeyListener.GetInstance("0123456789-/");
        field.SetRawInputType(Android.Text.InputTypes.ClassNumber);
        bool formatting = false;
        field.AfterTextChanged += (_, _) => {
            if (formatting) return;
            var raw = field.Text ?? "";
            int caret = Math.Clamp(field.SelectionStart, 0, raw.Length);
            var digits = string.Concat(raw.Where(char.IsAsciiDigit));
            if (digits.Length > 8) digits = digits[..8];
            // Insert a separator only once the following component has a digit.
            // That way backspace at the end never leaves a trailing separator.
            var formatted = digits;
            if (digits.Length > 6) formatted = formatted.Insert(6, "-");
            if (digits.Length > 4) formatted = formatted.Insert(4, "-");
            if (formatted == raw) return;
            int position = raw[..caret].Count(char.IsAsciiDigit);
            int offset = position + (position > 4 ? 1 : 0) + (position > 6 ? 1 : 0);
            formatting = true;
            try {
                field.Text = formatted;
                field.SetSelection(Math.Min(offset, formatted.Length));
            } finally { formatting = false; }
        };
    }

    // Gate every outbound share, including score links, before data leaves the device.
    // No verification token or birth date is persisted or sent to the WebView.
    void CheckAction(string action, JsonNode? value, Action? approved=null)
    {
        if (action == "uiLanguage") {
            string? language = value?.ToString();
            uiLanguage = language is "he" or "es" or "pt" or "fr" or "de" or "ar" or "it" or "ru" or "ja" or "ko" or "pl" or "tr" ? language : "en";
            safetyLabels = null;
            return;
        }
        var notice = action switch {
            "routineLink" => "Create a routine link? Anyone with the link can read the routine, including its name and song titles. A copy goes to bna.co.il for 90 days even if you cancel the share sheet.",
            "scoreShare" when HasPro && value?["routine"] != null => "Share this score? A routine copy with its name and song titles goes to bna.co.il for 90 days even if you cancel the share sheet. Anyone with the link can read it.",
            "scoreShare" when (bool?)value?["progress"] == true => "Share this progress card with another app?",
            "scoreShare" => "Share the practice score image with another app?",
            "sharePdf" => "Share the entire chord PDF, including any lyrics or notes on its pages?",
            "routineFile" => "Open a shared routine file? Only open files from people you know. The sender chooses the routine and song names.",
            "routinePaste" => "Open a shared routine? Only open links from people you know. The sender chooses the routine and song names.",
            "driveConnect" or "choose" => "Connect storage? Songs, photos, notes, practice data and settings will sync automatically until disconnected in Settings. Other people with folder access can read them.",
            "lesson" => "Open a lesson outside Guitar Lab? Only visit links from people you trust.",
            _ => null
        };
        if (notice == null) { Command(action,value); return; }
        void Stop() {
            if (IsDestroyed || IsFinishing) return;
            if (action == "routineLink") web.EvaluateJavascript("window.routineShareDone?.()",null);
            if (action == "scoreShare") web.EvaluateJavascript("window.scoreShareDone?.(true,true)",null);
            if (action is "driveConnect" or "choose") Emit("cancel",null);
        }
        if (checkingAdult) { Stop(); return; }
        checkingAdult=true;
        var date = new EditText(this) {
            Hint="YYYY-MM-DD", SaveEnabled=false,
            ImportantForAutofill=Android.Views.ImportantForAutofill.No
        };
        FormatBirthDate(date);
        var prompt=new AlertDialog.Builder(this);
        prompt.SetTitle(SafetyLabel("Online safety"));
        prompt.SetMessage(SafetyLabel(notice)+"\n\n"+SafetyLabel("Keep personal details private. Only share with people you trust. Children should ask a parent or guardian to review this action.")+"\n\n"+SafetyLabel("Enter your birth date as 8 digits (YYYYMMDD). Hyphens are added automatically. Checked only on this device and never stored."));
        prompt.SetView(date);
        prompt.SetNegativeButton(SafetyLabel("Cancel"),(_,_)=>Stop());
        prompt.SetPositiveButton(SafetyLabel("Continue"),(_,_)=>{
            bool valid=DateTime.TryParseExact(date.Text?.Trim(),"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out var dob);
            date.Text="";
            if (!valid || dob>DateTime.Today.AddYears(-18) || dob<DateTime.Today.AddYears(-120)) {
                Stop();
                Toast.MakeText(this,valid?SafetyLabel("Ask a parent or guardian to approve this action."):SafetyLabel("Enter 8 digits for a valid date (YYYYMMDD)."),ToastLength.Long)?.Show();
                return;
            }
            if (!IsDestroyed && !IsFinishing) { if(approved!=null)approved();else Command(action,value); }
        });
        var dialog=prompt.Create()!;
        dialog.CancelEvent+=(_,_)=>Stop();
        dialog.DismissEvent+=(_,_)=>{date.Text="";checkingAdult=false;web.Post(OfferRoutine);};
        dialog.Show();
    }
}
