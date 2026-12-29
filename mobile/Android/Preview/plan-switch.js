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
