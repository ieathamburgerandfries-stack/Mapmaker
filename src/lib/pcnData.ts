/**
 * Singapore's park connectors as short encoded lines (Google's polyline format, simplified to 15 m), so that a sign can be
 * recognised as part of the network without a connection. Made from NParks' "Park Connector Loop" dataset, data.gov.sg,
 * December 2026. Contains information from NParks accessed under the Singapore Open Data Licence.
 */
export const PCN_LINES =
  'apzF__uxRJH _z{FkaayRe@~JZ~d@`BfC|EpBd@pA]pA{EtEmAdDNxKhAlH_@~CL|@z@X msaG_q{xRd@X munG}fuyRzAd@SfBlAULj@{At@~@|B}BzCiCpJtAfLm@bInAhBvGzCbErGbA^vAeBpA' +
  'iE`@yFdAUdDbG`GfClb@q@@~@pHn@`VpSNfApp@bp@ w|`Gce}xRXP ytfGajbxRgRIoB`D g}~F}_hxR@h@eAn@ wv_GejgxRMJ qw_GchgxRe@\\ e|_GidgxRKJ yc`Gw|fxR}@v@ og`GiyfxR' +
  'KL sb}FmzfyReH{W {bmGqn_yRLe@ wibGcv}xRJM kjbGiu}xRHQ ewfGc{zxReEsH k}fGwd{xRbFuE`EqBpc@qC m_hG{gzxRhHsIjOoIjGwF g{vGsfwxRWD wkvG}hwxRiNdA ovbGsanyRxS' +
  'aMh[y`@fGrMxBjCjGvRz\\nDxClDhBe@yPok@nDmA yrdGk~jyRl@`AbMiM w|}Fu_ayRFcB o|}FybayRc@S }o|Fwm_yRkAwEqDkF{]s\\u@p@t@nAgCwBvAg@oCgD _w{Fsl}xRcA_JzB] ovaG' +
  '_frxRrAyB eyaGcbrxRfAeB wtbGsrpxRDQ }vbGelpxRdAmE epkGkfnyR}IAFaBcWqG guhGaslyRdSdDh@qC {~oGwihyRsJcR{Bu@sAl@wBbEiFQaBh@oIxQ i~aGca{xRzI{N shnGmewyRqB' +
  'vDqAzNkApBB|BaIdY ea{FwspxRwAnA y`{FatpxRKH anlGorbyRHyKzBqHdC@ qzlGmwayRvHkKdAeIb@?[cA y~yGwatxRcCwO ekzFqduxRuAtA u_~Fwj}xRmCzBuCFkAz@^pC q_oG{eexRL' +
  'q@ {yjGm}exR{B|BeAbG e`kGipexRk@nD uakGejexRiAnI _}{GaowxRtKvCpC|D~JxGnBrE iuuGwcpxRjT|P^pA q~uGukpxRvFrE ehaGsj`yRiBaGuDeFqGmCaKq@By@ uehGo}fxRUG szb' +
  'Giz|xRkHoCmGo@{N|@ a}cGg~|xRmEdAoClC_K~O _tdGsf|xRxBfC _tdGsf|xR_LlP_Gr@ yvzFad{xRG`D qllG_uhxRDD iwkGeb{xRcAlU oykGakzxRcBzQ {zkGwu{xRnBrHFzF e}kGsuy' +
  'xR_BjO qclGgv|xR|DzU _glGae}xRfBfM mhlGia~xRd@lX iilG_y~xRZvU ujlGmj_yRh@hO ch{Fw{ixRxC}CtE_N~E_TRmFnAqArDvDmBhEwAbImEhG{AW mewGc}lxRNO gulGq|nyRa@gEd' +
  'AiG_@eBb@qD _slGarnyRm@tFwCDcBdFNnA_BnH?b@~A`@u@dDkDvA_@~EaCjCaE`M_CPgBxAyFjMuDvD}@~D~BnCcBu@Kq@ itlGkjnyR~A?t@t@qB|H`EjBz@`CbGfAnAvByI`F}FsEU}@uFaA a' +
  '~lGgomyRpClAQhAqA`BmBj@W`FcBnBa@fDwBlD_BEkAmA knbG_ufxRhJYnTqKDyBgI_Pa@eCVwCjGkLFkC gyeGsafxReAu@ mifGgmfxRa@j@ gofGugfxRID ywfG{ffxRKA kbgGuifxRq@A a' +
  '|gGybfxRo@@?u@ umeGyxexRlAt@ {yrGqdnxRy@? aorGm`mxRXjM gnrGcrlxRCpGa@V morGyhlxRElA qyxGgkoxRtE_D eoxGcroxRdJS spwGefnxRnGhA iuwGggnxRtC`@ ozwGagnxR\\D' +
  ' szwGagnxRB? oppGipayRW]\\c@~BX|By@jDtAjBBZnAw@jA moaGkp}xR{CsA itaG_s}xR]O guaGos}xRXi@ mvaG_u}xR?? c_bGeo}xR_@b@ emyGm{jxROG opaGa{{xRv@z@zGsJlCaP {' +
  'xtGuloxR_CgBaAT }daGyx|xRL[ mzvGyklxRBL {twGc{jxRdDsBi@_D _qwGwckxR?K _qwGcdkxR?mA eewGiimxRoAvC _qwGqfkxR?O _qwGagkxR@cA c}vGganxRaC_@ eyvGualxR?z@ _' +
  'x_G_toyRhB|LxLda@ yyrGsdnxRzCbRjAxAzAnGRvD cz~Fk_~xRQuC ybnGiffxRbAOfDrBTbB|CWbFhA mgnGmmfxRItB|ClB muyGiyrxRWgC axyG{}rxRz@H s|zGguvxRZN _vzGqkvxRpGx' +
  'I qpxGemvxRKF wzzGmrvxRlCnE w{zGwtvxR^hA {{yGwquxRjAP egzG{xuxRLP mmzGw`vxRFF w}{GmowxRVJ }bzGmutxRn@eL~BkGjCcD }bzGortxR]y@\\c@ kl}FctgyR{Ar@w@{AYl@ ' +
  '{ptGsreyRgA_MrA}JjO}FbMa@ uxiGi~pyRx\\x[|@lC`BNpAjC|BhAhIjI~MaMnHQ mydG_akyRfDlC y`dGeojyRmAmZ uz~Fuh~xRD_B o|xGiuqxRaKeJ ovxGcjqxRU}@ gglG_ojxRn@kA o' +
  '|}FybayRhFa@ e{tGeswxRIX e{tGiiwxRGx@ m{tGogwxR`@\\ kztGqfwxRdGH s}}FmcayRiC_YyAiBqCU}F~@L|@bC]u^|EwByBgBqO ertGgfwxRTB oqtGcfwxRlFx@tHxC ekaG__sxRC_A' +
  'yIsA _kyFqa~xRaIhLqExJgJz_@ eczFch|xRyOQ s|eGsenyRaAr@jCtDiTlP evzF}t{xRSzO o|{FgorxRBO awzF__{xRN`BhGrC ugwGqdmxRkA|@ ub}FmzfyRd@~EtLn]LxHnCxMvA`CzIp' +
  'd@vF~p@w@bZf@dC ucyGadoxRzBsA wfxGwymxRZq@ _dlGi{nyRbFMCgAbG[OkMjBmSz@qDxAsBdFmBrSH~RsJnCwC cuyFgvpxRwCmA }d_Gao~xRnDbF }}~For~xRaEhA _d_Gep~xR]b@ m__' +
  'G}g~xRkH`G}Dl@SgA mp_Gu~}xRwJeBy@uA qe{FyqpxRWF kryGmnrxR}@_G mgnGmmfxR{@}EtA_S wedGqh|wRBh@ uedGkm|wRAxC mgmGqmhxRm@d@ spbG}qfxRhOoAhRaI u~cGylfxRfi@' +
  'qC oadGqlfxRiXz@ }zdGujfxR?@ w|}Fu_ayR[wB awbGokpxRBU glnGuxdxRu@qGgA[ {mnG_yexRNC spnGebexRwHcA uznGmdexR{Cm@ c{nGc`fxR]eH e|nGijfxRe@}E y|nGcwexRf@}' +
  'C q{nGa|exR@Q ifbGiz}xRhAp@tG`@ wbcGujoxRLe@ aeyGacoxRj@_@ kfcGk`oxRrBiI g_lGc{jxRn@cA iplGscjxRh@V wtlGkfixRo@mB {vlG{xixRjAyC ef{Fs}txRrAD utyFemtxR' +
  'xAl@ cpbGuczxRTJ exyG_gsxRTc@ {v}Fml{xRZ_@ o~}Fcv{xRg@N mmfGgahxR}B}B oqfGgehxR{@mI msfGaphxROqCc@]sH`C eraGms}xR~CdB sg~Fi}|xRxChEPpBs@hB ge~Fin|xRvA' +
  '|K gf~Fwg|xRr@_@ yd~Fqn|xRMF ej~Fe`}xRpAF sg~F}_}xRP`@ ag~F{~|xRzDxFJ`Cm@~B o~}F{i|xRa@^ wzyFaptxRNk@ gzyFmqtxRPD uyyFgqtxRQtA gzyFqntxRpDj@ qc{Fm}txR' +
  'x@BBc@}@^ sobGmczxR`C_G qkbGmkzxRFK u|hGe|uxRRC a{aG}i}xRuDzC mwtG{y|xRz@uDbSjK|GjBnHZ~OmA~G`@dGbBvGzDzG`@lDhCzL{Sf@yCQcD}AcDyN{N}N}WmCyBx@aBhBpB~@c@t' +
  'c@nEtEaAzBuBzF@ mnmGufjxRkBeA }ppGistxRcCaBgGm`@ }~tGgooxRoB~JcQrf@oDD{Y{E oghGk~fxRkFY {nhGe_gxReh@`A_HpCsHrI u{rGqdnxRcCxA_E@mA_AuGgAFwAsZqXcAnAgEuC' +
  'mDvF}AL]g@\\uArE{HmAsA kjrGghvxR]rA _hyFmzpxR}GfCeCA ylrGgecyRwW_K~B}GuMeEqChFcDoBcIcLqEcKm@mIdAcHeEuDYqB _pyGkirxR}@yB }hxGykpxRUc@ grxGmnvxR`@S^t@ w' +
  '{zGwtvxRh@[ kpdG{yjyRwBrCuF`CuJdOiE`EwDhB}M|Wb@~LnFlSrAnAbIzC~Ea@tB|@dB_DvGYhDsIrAeAPuKrAkG u`hGqfzxRuGhHkDfAuAzBu@zDyDlBu@lDoCpDuB_BwAdBQpBiA\\mAjB }' +
  'ukGkbyxRs@^l@jC cvkG_}xxRbD_A`KQjAfBjAfJqKtCuDWmAwB@kGi@wB e~kGqbyxR|KRhScD cixGilrxRp@b@ qgxGekrxRjGnF gnzFiwzxRlCpBj@pCkMxI }opGmzsxRgAuGfCsHyAeE wp' +
  'pG}rtxREK ozzGcuvxRdIeF aexGctvxRoJ|E }pxG}lvxRmT`L i}pGywuxRGm@ acwGspmxRy@pE i_zFu{pxRME _}yFmzpxRiAg@ i|yF_zpxRUM _yvGsbqxRhA|@ e~wGwbrxRpEjD cjvGy' +
  'fwxR?O gkwGcmyxR~HlI kcwGekqxRLL gawGubyxRVR i`wGycyxRgHgI o_wG}byxRY[ graGep{xRRW opaGa{{xRg@g@Zp@s@n@u@a@Xb@ csaGos{xRpAiBeAeA ksaGey{xRRD yvzFkdzxR' +
  'qAdB ij{F}uvxRJbB ok{Fy_wxRHfB ek{Fq|vxRZrE _dxGwroxRfA@ }|yGyzjxRMH yvuGaepxRn@h@ ajrGauvxRz@vBD~C s}`Gup}xR]@ }tvGibnxRM~AaA@ mwvGg_nxRuD_A gidG{y~w' +
  'Rj@mX_ByEuEmG cq{FcpsxRKd@ mhlG_qdxR_H~DeAs@ kwlGmpdxRsBwB qfcGw_oxRDS }arGohgyR}YxMcTbC siqGmchyRoVfY carGeigyRYT guhGaslyRc@aOmByIqDmGySkSd@gCcAQq@t' +
  'DsJqCkTCmOlEaGv@ qcyFo~sxRlBjA cveGirkxRj@t@sFtL{BxCiCxA gefG{zjxRgGzD yffG{cjxRnApD@dF kmfGepjxRjE|J onfGgqjxR^T unfGqtjxRKF cyeGatkxR~Av@ qdfGi{jxRU' +
  'L _gfGgdjxRDJ omfGqpjxRBJ omfG_ujxRe@L aofGitjxRP`B _|xGmtqxRO[ ykcGwwayR]g@ ityGmvrxRc@{A osbGwh}xRcFlM u{hG{xzxRi@K _tiGgszxRk@X cwkGed{xRE~@ mykGuk' +
  'zxRAT s|kGcxyxRQnA s}kGk_|xRvAtH e`lGgeyxR|@?AtA wclGyv|xRDP gglG{g}xRFxA mhlGgb~xR?^ kilGcz~xR@b@ sb~F}sjyRjCtEa@hEhCvFvEzf@h@bA yk}FisgyRoA}Cf@y@ av' +
  'yGq{jxRq@xAiDaA _klGum_yR]uY illGok`yRYyO _mlGs~`yRi@_IyLqK kozFejuxRfAR afwGs~lxRr@j@ mdwGg}lxREt@vDjE {~vGeulxRVb@ c~vGatlxRtBfG iukGykkxRjAcJ incGa' +
  'zayR_@G {mcGczayRM@ ylcGmyayRa@U wlcG_yayRAM _cfG}{hyRiBDyAtAyF{Ems@q[oHgBaGM suhGsajyRCah@ suhGsajyRi@l@ }vhGe`jyR__@Y a{wGowjxRO@ sefGyxkxRnKvC kh|F' +
  'giixRlGeCjDdAtEq@tJgK@uA sfmGu_kyRmK|SwGlEmZhb@a@WeErFiQbPe@{@aGzE qooGejhyR{IyM_DcHsGkU sn{FyouxREZ q_hGwgzxRlHwIjOoIjGwF {nbGah}xRhC{K ugbGky}xRXY _' +
  'w{Fsl}xRlSoE|OsG`ScMpO_O {fzFqg|xRtBQ _tzFuh|xRc@jD kibGqv}xRHM wsoG}|`yRoApCJ~@zBbAHhAcA`@{Fc@qAqBhAkCi@}DeMiBoA~Al@~BqCs@m@n@Kz@dA`DrAT`Bw@zA|A`CMVq' +
  'AgAeDzAcD _zcGa_txRsUcI_EqFuFoVNyPjBeGUsH krcGotgyRb@}Ba@m@ a~cGa|iyR_AqBM{IP_BrCKNiB_E~@ uelGyhcyRAo@gAK g}wG}xvxRkFpC _myF{y~xRtItM{E|CZp@uAbB _{wG}' +
  'yvxRgA^ ofwGcdwxRoSdI _ewGidwxRo@D cuzFic|xRa@jM ymcG_knxR`BwG aibG_w}xRj@kA _|vGmfwxR_HbA mrdGwc`xRwOeSeA{G keeG{`axRu@C k_gG{shxRqE\\yDm@yIwImKgCsIa' +
  'GyQ}DfA{NkHqA }jcGgg~wR@? {jcGgg~wRp@^ iicGgf~wRzGjB m`cG{b~wRbAV i~bGcb~wR|@T k|bGma~wRj@N _{bG}`~wRTH izbGs`~wRVF qybGk`~wRRD }xbGe`~wRND mxbG_`~wRL' +
  'B _xbG{_~wRzBd@ ctbGu~}wRfFbA {lbGq|}wRj@F okbGi|}wRTK yjbGu|}wRVG escGui~wRtF~A uidG}w~wRFvDxTfG mobGiczxRP^jCoG qteG}ahxRo@q@ {weGmbhxRR\\ ccfGszgxR' +
  'QS gffG{{gxRWZ gweGoahxR_Ab@ mglGunjxRDI _xlGasixRHwA g_vGilpxRVT sdxGktvxRMF {qyFwktxRdBxA unyF}htxRLN gnyFmhtxRlCbC yiyFidtxRXR ko_Gu`~xRm@J clmGkwe' +
  'xRCI ymmGe}exR[i@ {yyFuxpxRmAi@ ep`Gau}xRo@eA ujlGmj_yRTmA_@Y }klGkh`yRKcB cmlGi|`yRBiA c|lGeuayRNgA`@? {ivGwhwxR{@E cjvGigwxRFm@ uvvGu`qxRnVlS gr`Gyw' +
  'jxR@iB uqbGwpfxReBB o_dG}lfxRg@B ujeGkyfxRKI woeGwogxRJi@ aveGochxRk@I gybGgepxRBK }{bG_~oxRH[ g`cG}qoxRhCaK _acGwooxRVeA ibcG{koxRh@{B c|fGm}gxRLpD _' +
  '}fGswgxRqA@ y~fGeqhxRrAbR {_gGqwgxRaA@ qbgGmwgxRuDpB_Hl@oBbGiAv@gFk@_BVeDxE qfhGcbgxR]vB knlGcpbyR_@@?kAh@A er`Gc{jxRz@Q ms`GqwjxRbC_@]rA cpbGkrfxRq@r' +
  '@ {tbGspfxRZe@ iocGizayRGG k|{FworxR~CqSlGuH _~_Gqd~xRoAp@ ssnGgagyR_]yW{GmI w`pGydhyRjAm@_@tA w`pGydhyRiN~R suwGo{qxRfQhO cxwGo}qxRv@b@ {ppGcstxR?? s' +
  'byGuwrxRx@\\AdA q`xGqpoxRe@cA szwGagnxRDmA ujjG}mfxRwAxA k`tGo_wxRx@Ng@pAZL inrGqevxRl@[ }g}F{wixRsE}BvFXnFqDfLiAiBr@Hj@ mriGgrkxRkHM y{iGurkxRk@? aza' +
  'G}j}xRtCoC|D] muyGiyrxRaAQQ_C _~_Gqd~xRwG{KoEm@ izuG_mxxRy@yF_HqG_C}@}DE gm`G{r~xRuAW }o`Gss~xRaBqBUqE_AF }vbGyazxRgB_@EfAcANn@~E gesGyvqxRBZ {lrGmfvx' +
  'RfAz@GhA cesG}uqxRG`B kesG{rqxRmAtF}AfA _g|FymqxRvGcOz@yO eawGgbnxRwBUBxA ia|FgfqxRaB_DuAt@ y`|FoeqxROW y`|FccqxR?kA qh{Fq~txRAJ }i{FyrvxRHzBaC`NbAhO ' +
  'qk{FqouxRaBG ia|FobqxRNS ou}F_m{xRlD|H _v}Fmm{xRNL gc~Fyl|xRq@w@ qf{FgqpxRy@x@oSkJsCoDDeA kllGythxRl@`BkGdCiArD iplGq|hxRz@|B _iyFuctxRlDdD iwnGwiuyRz' +
  '@xA iwnGwiuyRz@xA iwnGwiuyRz@xA im{FgosxRyB[ oq{F}nsxRfCb@ }n{F_nsxR@G u{fG{wgxRi@F e|fGa~gxR@R i_gGyshxRNrA q_gGqwgxRI? }agGowgxRS@ ofhGkbgxRAF mkaGc' +
  '}rxRBY {kaGuyrxRBY wlaG{trxRDU _naGarrxRFQ ipaGunrxRJO {saGyirxRHM }vaGierxRLU uyaGmarxRNU }zdGsjfxRE? ayyGcpuxRMa@ ivyGgsuxReB`A _hyG{~uxRwF|CqEtE k}' +
  'yGozjxRWPgDwEoEmKkB}O{BeA}FsJ_I_PHkAdAN~CbJxBbAfFlG sscGki~wR?? sscGki~wRs@h@wDuB_A`A{@? {~cGui~wR}@aBgH_BuAqAWqAcF?fAxEjCtCdDF|BvAt@K {~cGkc~wRc@kA m' +
  '_dGei~wRPO m_dGei~wR_BIWvA ecdGwf~wRfB\\NkB __{FgexxR~BdBPnD erzFgcqxRk@j@ sixG}lpxR}CaJ eppGcpayRqAA k}aGyk}xR{D~C ye`GitryRfAbP]~Dl@xIxCdOAtDvDfNYn@' +
  'kHhBv@vC ye`GitryRfAbP]~Dl@xIxCdOAtDvDfNYn@kHhBv@vC ye`GitryRfAbP]~Dl@xIxCdOAtDvDfNYn@kHhBv@vC kgmGkbjxRCC _nmGmfjxRMG yqmG{hjxROI emzGo`vxR~DrF wfzGi' +
  'xuxRlBdBlFjB ye`GitryRE{LaAiB_DoB|E_G@qDoA}I~A}Ba@cCiFaBpHuXv[qaAdAoRaBaLgSa^uI}^}BcEqCeCoFyB__Fw|A_INmInE}BnDcIhW azhGoo|yRoQ}EiLp^mEfIpBhBK`CwF~QwCj' +
  'GaBnAkBMy@bCb@hD|DbF`AfGSvFyBzHiCfGaC~@k@|DmLC wmcGsrmyRxU{M sl~Fq~ayRlD]lBzAvCxZdCjF }m~FuajyRa@BcEmOaDoBqFJ{Q`DAg@_DT{v@xHlCh]ue@bD ufnGuikxRIw@nBW`' +
  'XyApJsArGFhBcAxK}@lJ{BbHh@lAgA?kAbA_@lGw@jAR~N}CvNJr@h@jLeC _dlGi{nyR`@Aa@@ _flGg{nyR~@A _flGg{nyR~@A illGw~nyRhEnB eolGo_oyRzAV eolGo_oyRzAV eolGo_oy' +
  'RBwBiBcEE_GuAyCq@}KaCyM _slGarnyRuCy@B{CtB_DxAaAz@H }pwGeikxR?Y }pwG_jkxR?cA }pwGclkxRXA {dwGajmxRIV cpwGelkxRl@iCtDo@ _iwG_rkxRNK ohwGkrkxRbC_C kdwGk' +
  'vkxR^[ kcwGgwkxRNaDyCuD ugwG_blxRMM chwGmblxRe@_A iiwGmdlxRCM mkwGowlxRl@k@ ajwGsbmxR~B~B mzzFq|wxR[zA m`aGau|xRoCwB odaGuy|xRjD`C m`aGau|xRaAtH c_aGs' +
  'u|xRJwD`CkF uz`Gwb}xRoAw@ uqzFycqxROP {f{Fs}txRT? _jrGchvxRbAaA}AiFR}BoBeEiAQm@iAo@iEm@T qnxG_xpxRYcA evyGq}rxRhKz@xAvB s~kGgedxR_B}B u}kGwcdxR]o@ iwk' +
  'Gs|cxRs@? _wkGw|cxRIB epzFw~txROqA }vcGcz|xRzBv@I~B k|cGeb}xRFxBdDfC uu`Go}~xReAqB }vbGyazxRdBC euhGavzxRoEyA _}hGgyzxReJDyJxD kuiGmrzxRqT`J {jiGkvxxR' +
  'eArAkC|M ssiG}~wxRqAdKgFpNcBrIk@lFZtBs@dC^pFc@t@ _oiG{xxxRDcA|BF y}iGiayxRVN yljGugyxR~@A }|jGagyxRd@Q cmiGozxxREdAlA|@ mqiGydxxReAzD a|hGi|uxRfJyB wb' +
  'jG{|uxRxZfAfIq@ ikzG}jlxR}AiI ad}FsbixRKi@ cd}FubixRIg@ md}F}cixR_DiP uf}FgbixRl@B sk}Fw_ixRzCoA ew}FozhxRjJeD m|}FowhxRxCyA cp~FwghxRbJwF o}~F}_hxRzA' +
  'CxGeE wv_GejgxRlUkP\\aAa@sA qw_GchgxRJu@ e|_GidgxRlB{A yc`Gw|fxRfFeF og`GiyfxRv@u@ km`GmifxRfAeG ex|F{hixRaLvE mp`GwujxRwXvUaGzXNpElCpFx@rF_AnDmFxIQ`D' +
  'zJbTdBxA i}aGmz}wRwI{@ e}aGkz}wRCA kzaG{y}wRyAO suaGay}wRwCY csaGsx}wRoAM inaGww}wRyC[ ymaGuw}wROA ajaG_w}wRwBU igaGuv}wRwAI egaGuv}wRC? egaGuv}wR?? i' +
  'f{FqqpxRGH ewxGalqxRFg@aDcF }iiGodjxRlAT qziG{}ixRtBoA s{iGspjxRrDhH[|E i{aGuw}xRJB up}F}`{xR{AmF{AsB {v}Fml{xR_DyC mv}F_l{xR\\_@ avfG}whxRxMe@ i_gGys' +
  'hxRxG}B _ilGyqcyRvC`@TlC~FRpEu@pCiCoAEt@kBaBoDmFk@wDkDeCQwBbBo@w@ koxGczpxRaBqHaCmE q`{F_txxRL|GvA|A q`{FuwxxR?tB kyzFeazxRkBnD w|zFu{yxRxA|A@i@c@hC e' +
  '_xGucrxR^\\ }rkGawkxRp@u@ _olG{bjxRpFyJ y_yGufoxRfEqC wlqGwzexR?gPlAcLbAyDxAoAnGcAlInArNb@f]mC _|nGutexRYmA a|nGiifxRC_@ k}nGgqfxRCM u}nG{mexRBO mnlGs' +
  'xhxRz@rB sulG}ghxRfD~B qdoGkdgxRn`@wCpViLzToP {rxGgpoxRhAi@ qpxGqqoxRj@Q {`yGqtrxRhJl@xDbArEtC welGkqjxRZm@ qlaGqurxRTcC wmaGsrrxR^gA sh{Fe~txR}AnZ }v' +
  'uGwlxxR`AE {fbGez}xRDA opvGy}xxRn@R qocGqzayRMK msrGsrdyR`@aAmAaBtA_@fAkB a{cGeemxRPq@ encGyinxRJe@ caaGew|xRZ{D|ByE e}`God}xRLS miwG{dlxRk@sDeCwEz@iC' +
  ' }_xGadnxRzAk@ mbxGganxRr@}@ mpxGiomxRkHfK i~aGca{xRPL cmxGyomxR`@G alxGapmxRbA_C cmxGyomxR]j@o@a@ cmxGyomxRo@c@]l@ qoxGoomxR[D {ebGwszxRzEsK m~aG}_{x' +
  'RTW _wuG}zmxRqO}B qgvG{~mxRsEu@ envGq`nxRwEw@ mydGqakyRn@q@bDvC i~~Fu|lyRE_I}@wDL{E{EqO ot~F{blyRwHuX el~F}lkyReGwT sb~F}sjyRiHmW {hgGu_`yRb@u@w@a]oLw' +
  'YCqO y~cGmc~wRKdA gcdGcv{wRTZ kedG{d|wRQtA aidGas|wRzBO oidGgw}wRsAN eudGcp|wRHf@ ixdGqb}wR?h@ cemGuq_yRmHgEaGcKgIaAyEoCoEmAeR[_JmR_QgG ujlGmj_yRqV}@ ' +
  'ebmGqn_yRU? k~oGsiayReAcA}NqC gcdGsjkyRtCkDhAaG evbG}anyRmAs@gZpQoEj`@e@T^DcBtN}AjAbAnAw@zFqQ|R {}gGknfxRh@a@ schGcnfxRJ? kfhGw}fxRc@S ekhGymfxRL? ah}' +
  'FcvixRMc@ }idGemjyRbH_A wuxFewsxRfAL yn{F}nuxRjBP {sdGyb`xRl@S {sdGsb`xRyOmSoAgI _w{Fsl}xRaP`BwFo@oAoAB{BrAi@G_NmBmKeA\\?lAm@R?eDbDiA[oDi@Y|B{H@iJ {~o' +
  'GwihyR{@|C qlwGavlxRb@m@ aoxGyxjxRmEL ouxGkxjxRm@@ }vxGixjxRe@a@ eplGu|hxRgVbN kpzGkonxRfa@eK cnyGq{nxRDoAhAk@ skyGm_oxRpEsB uoyGyhrxRIQ {jrGgbvxR_AdG' +
  'wCbIsIfN {tuG}lxxRxNhD mpzGm|vxRpEdAf_@{RhT|_@`Ag@ w}{GmowxRuB_BeC]kDtAmGYCcEmAR as|GiqwxRXbApLpG~@i@nBsG sabGismxRmFnOHnAjBxA mbbGk}mxRVnF mbbGk}mxRq' +
  'ByBb@qB {dbGwdnxRlAjF yjbGcrnxR|DjL uabG{umxR@pA }_kGkqexRG`@ qakGyjexRCR glkGakdxRIL c_oGmgexRl@mE uebGuaayRk@C {upG_payRsGi@{EcDoKoTyRuR o{}Fo|}xRcF' +
  'eB}FmGoDSeGjB sa{Fm~txR`BR q~zFy}txRFB i~zFu}txRPB w}zFq}txRHB cpcGa{ayRy@oGmCwHeFaK_IeIm@?sDhEwCdIgFbGiFzA}]fEmIzC}Lc@{\\uK axrGipdyR_@xAh@rA~BGjDoA ' +
  'u_~Fwj}xR[eBf@}B]i@kGmC}DsEcE_AmDZ a_oGa{fxRmAeE umpGeaayRKsBrAqE[eE uq`Ggw}xRaA`@ ufbGgz}xRJA skzFahuxRCp@ oz~Fuk~xRw@aE u|~F_s~xRg@N g|~Fwq~xRMg@ uo' +
  'fG{lmyRyRrO {{dGedkyRh@P cxaGyv}xRND }zaGqw}xRxAV agyG}wrxRTH kfyGswrxRvBA {`yGqtrxRRR ydqGosfyRiDdFwInHoAdDk@fGmA|B}AZgG_@}Bp@mE`GwD`J{@bIj@bClADnEqB' +
  'fDIbF`AbBfBIfBqE|IaBvGS`L _ppG{pgyRsXqQ ozoGodhyRm@m@mBjA ogrG_icyR?pEx@xA {nlGwwdyR@e@tC] cjlG{ydyRvFSjHbAvBk@zDrAnTdPz[zJtSlTlFf@l@l@ ynlGwwdyRiCj@i' +
  'Co@eKSwHiEiDaGsAcKe@_GpByPgAyDmGaE_UqG sslGsldxRwByB {ykGa~cxRq@gA mdkG_~dxRyF|Q qlkGsjdxRmIzL _dkGu_exRMt@ e{nGi_fxR@Y mmjGckfxRqItJ _xjGm_fxR{@~@ qp' +
  'zFkauxRCqA|@cA]a@ gnzFoauxRy@nA ajbG{u}xR{Du@ gx~Fke~xRiAa@ uz~Fad~xRBkA kozF}iuxRIxA eszFc{txR?P epzFw~txR_BrB q}nGknexRp@iE qpvGq_yxRqIEkCeB wjbGkes' +
  'xRjGP kbbGydsxRT? }mnGsvexR@kA epnGcbexRMA kznGidexRIC {}lGw~ixR]M w}kGg}jxRhFuK }qyGemrxRMg@ am}FazgyRcCeK }r}FeuhyRv@|M ugwGc{lxRJO mweGychxRMj@ ucf' +
  'Gg{gxRc@Vm@k@ alfGy_hxR[Y qsfGqohxR?M cpbGkrfxRv@sA ioaG{qhxRsDyJW{EhF_UjD_HpT_S }zdGujfxRsDaBPiB ozbGcetxRy@ZeCfHbAlDD`D|C~B gybGolsxRNH wxbGelsxRxI`' +
  'E {i|FcfixRiA`@sCWiInCvDfKxCGxEyDtAaEsAwBh@iC _jwG{xlxRhAgA s~yG{_txRE{@ uqbGa`zxRFm@ mqbGoazxRh@eA qhbGqnzxRjAoC efbGaszxRHU afbGmszxR]U gjbGikzxRf@m' +
  'A ojbGyjzxRFO ws`Gev}xRFX _|yGutsxRZk@o@wG_Aa@ q{yGyssxRM[ {~cGkc~wRn@P\\m@QmD kjbG_kzxRa@S {_bGca{xRl@d@ q}pGgyuxRGk@ m{kGi`dxRgAmB _|nGutexR`M}@ uab' +
  'GydsxRpJd@ e}iGurkxRwLj@_@`Cd@`JtM~O ktiGaflxRfArKKnC {viGk`jxRvEsBdEO }bwGwjqxRb@Z oriG}tkxR@tA a|iGeqjxRLP ozcGwfmxRtDcO }~sG_|vxRpEhBjCAtd@dR wjsG}' +
  'hqxR}DbJZ~GpIrg@nIh\\d@vH y}pGszuxReJWk`@{K q_aGsp}xRsLJ evbGianyReMcR_Au@aAj@eGaI}Fq@mHA[f@uKdAgFxAyNjJ^d@eFzDU[iGrEyCeD_Ap@ krcG}sgyRc@V\\tAbG_AhCjA' +
  'PlA`A`@jHfUxB~CJhB`D|FGlD|@l@j@gA|@~Bk@_BrAm@t@`Bm@eBjTQpDcGtN}Bc@uCvAAj@dDrw@aUtAmAzF{AGa@zQeGhP{B`@|B a}wGmenxRdAq@ mexGa|mxR~AeD ubwGmsmxRKxA yp_Gi' +
  '`~xRJr@ aovGo_yxRo@A _{zFwuyxRQnBxC|J_DpDgDLy@l@fAdF wsbG}azxR?v@`AB }xkGs|cxR]m@ m_iG}acyRFF {~hGcacyRIQ u~hGy`cyREI q|gGmofxRk@mEwFsF gchGcnfxRjDG w' +
  'jhGymfxRbFI _shGw}exRvA}BGmHhDuA edmGu}dxRy@iA]iD {cmGi}dxRIK i{lGotdxRqGyG _{lGetdxRII ydwGc`nxRf@xC ompGoalxRkG?kG_BsA`@cDuBuEr@iDi@eGHmFxAm@c@qKq@ ' +
  'q~`Gsp}xR_@? us|GelrxRv[kLhKuBdQiAJy@~^nB kjeGkyfxRlHnF {jeG{yfxR_GaHdBgK ateGmahxRjAr@~AnDKhH qbfGyzgxR`I_E cgmGigexRi@cC }fmGieexRE_A _o_GcxnyRbGfS ' +
  'umeGyxexRqJyG m{eGicfxR_M}H ojfG{kfxRwCdC qofGogfxRgGR exfG}ffxReIwA }cgGwifxRmCXqJrDcGN q}gGmdfxRI}H umyGu{jxRwBr@sCo@ otlGu}ixRcD}@gCZ u_mGu}ixRuFuC' +
  ' ogmGobjxRoE}B irmGeijxRmJ}E __nG{pjxR}EkC yfnGwujxR_HSp@sNz@{AtDY {wlGkoixRCuB unmGo~exR?? wlrGebkxReBoHiAsN\\qT_AySaCeIwC}R w|{GqdyxRhk@bgA {tuG}lxx' +
  'RtAkGvHyHhAaCz@O`D`EtAtIt@FNp@iA`@SeA}ASg@kA{D`C}BPMtA}A[RtB kmnGcyexRzD{@ y~lGe_jxR[n@ w}mGcpjxRg@W }enGgujxR[O s{bG{~oxRjAkE {rwF_|pxRkFl@ {zwFmzpxR' +
  'uF@ ecxFmzpxRmKoC epxFc_qxRoH{@}LjE gzwFqzpxRSB qbxFkzpxRSA soxF}~pxRQE so~F}anxRgP|T}EnPwCfQqGjHwWbb@ yrcGkzgyRw@cT_B}C]eFaB_ECkHoAiCr@{Go@{B ircG{yg' +
  'yROO egbGc`ayRsLYkE{@wBsBoCsGkAaIaBV ynlGwwdyRjEzh@f@`@YbA o_oGiwfxR`@G wwlGqnixRCY sinGmsgxRJhJ m~nGqwfxRQoA __oGazfxRA_@ avyGq}rxRcAmH kvwGk|qxRVZ {' +
  'qeG}ibxRw`@C }qrGqawxRzBtD u`lGkyuxReDLqBz@}B|FZ`DlCpC\\|AkEzFLzFyC`C_@rAtA~MSz@sB@{PwH{ISeFbBi@x@hApGiBlBgDa@eCyDmAc@{EdAwF_A cxxGkyjxRsA{@mQE }ixGat' +
  'mxRdBuD qywG{fnxRfCK izvGkklxRb@tH eyvGy_lxR@nI ql_GunlxRvAsJ|FwR mk{FknuxR`BrHEdE sk{FibtxRu@`R qk{FubtxRAJ o`nGk|exRQB ogiGycjxRtAk@j@oDsA@qAkAT_Bo@' +
  'gBZ]yBeFq@mF~@iDeBaFdBqJpCuBbC]Z}A]qI eciGwllxRkC|A{JrB i`~Fy_|xRz@vHlGrG gc~Fyl|xRQfA~AlG q`~Fab|xRHR q_~F{h|xRuB}B {`~Fkl|xRjAnA }c~Fwo|xR`BjB {c~Fc' +
  'p|xRAJ gb~F_o|xRj@rA g`~Fma|xRQJ ob~Fka|xRt@W cr}F}d{xRd@O y`~Fcb|xRF@ y`~Faa|xRNf@ yyxGacmxRcA~B qcwGi{mxRRdB }bwGcxmxRB\\ k|{FkmrxRf@i@k@Q k|{FwnrxR' +
  '@C ao{FsmsxRx@E ybwGewmxRBvB o``G_c~xRNpBeOjI yh|FukqxRx@cA ag|FqiqxRw@cA gz~Fmf~xRMgA k_pGqchyRgLpQcJ`IuBvIgDpGcPhPeD|LgBzC{NfBsBdBsDfHqApGRlCnN]`GvA' +
  'nCrBkIfNmB|GMdK ogrG_icyRHzBg@`@g@a@P{B ylrGgecyR~AFT_C appGypgyRsG`FyCxJwEvH edqGgtfyRSX edqGgtfyR}[}S ydqGmsfyRc\\aT osxFwvsxRlD|A }{xGa_mxRaAbE {hm' +
  'GklhxRsGxGoG`E gdfGcwixRcBzEbDjFd@`E{BxGiAZ u~`Gsp}xRAgB swaGsv}xR^J okcGswayRIC ckcGowayRKC wjcGwwayRKF cvaG{u}xR|BlA svaGgv}xRNJ sicGexayRc@L {hcGkx' +
  'ayRWD {_hGorlyRPwJdR?lDx@ ufgGm|lyR?A cd}FubixRiDqQ cp~FwghxRbJwF o}~F}_hxRzACxGeE wv_GejgxRlUkP\\aAa@sA qw_GchgxRJu@ e|_GidgxRlB{A yc`Gw|fxRfFeF og`G' +
  'iyfxRv@u@ km`GmifxRdAwF qtbGespxRpCuKhUq`@ g_aG{zfxRnAa@nP|I iaaG}|fxRfAl@ iaaG}|fxRs@l@EcA ccaGs}fxRx@T mfaGabgxRy@tC ghaGk}fxRMxB|AXrA{C }iaGgvfxRl@' +
  'eEaADYq@n@e@r@r@ _maGo~fxRxCG ui`GivfxRx@qA ek`GeqfxRn@cD gk`GeqfxRp@cD _jaGavfxRgDrU u`cGovdxRoHnM skcGefdxReF`F escGw~cxRuCfC qxcG{ycxRcI~EqFzA}FBaI' +
  'kB gbmGkl_yR@eA mbmGwo_yRuA}@ otcGywmxRhE_Q ytcG{vmxRH] u`dGewlxRrD_M a}iGy`yxRlEtCrFfB yjjGwgyxR`Ex@|ErC w{jGsgyxR|MA }zdGujfxR?? }zdGsjfxR?? qsaGgjr' +
  'xRfBmC cybGsepxR`A{D }oaGeorxR|@{A c_dG{`~wRiAnE kadGkz}wRkFpB qbdGgu{wRuBzA eedGqs|wROdE kedG{d|wRGkA }edGeb|wRIfE~AxD gfdGkr{wRe@Z cldGwv}wREd@uLzBn' +
  'AdM[^ }tdGyn|wRzJgC kxdGea}wR`BbP sgyFszpxRKD oozF_fqxReAdA clzFehqxRkBdA appGir~xRAxA`B@nLiEnM`@h@`@n@}NaEiWvBeU kfyG{_vxRs@^ }obGqw}xRsKsBUn@oGqA ck' +
  '{FekwxRe@p@XxH al{FamwxR\\z@ cddGaudxRBx@wQbW wfdGe}dxR`@~@ undGsbexR|FjD yodGybexRb@D yvdGa{cxR^vFfB^ gzdGujexRbGvD yzdGujfxRC? c{dGsjfxRkD~BaGvN a|d' +
  'G{kexRwAsA {aeGqpexRUQ {aeGqpexR`B`A ieeGcsexRvA~@ ieeGcsexRi@S gheG{texRr@b@ qheG{vexRfBvB {w`Gaa_yR_D_C {|`Gae_yR~@{BsKm_@ _faG}j`yReAH yeaGsi`yREi@' +
  ' ogaGki`yRt@G agbGyaayRCt@ chwG{cnxR`B`@ gvzFe_qxRqIbJ wtzFu`qxRo@n@ aanGg|exRuDP itzFcaqxRML qszF{aqxRWV ex|F{hixRv@E|@bD mvkG}ikxRb@{@ w`sGyjsxRuAjH' +
  'mE`LaArHNhDdErM ccbGwf}xReDkB w`bGae}xRkAu@ mznGsmuyRSO mznGsmuyRSO mznGsmuyRSO yawG{iqxRxGfF kjcG{tnxRxB{I wjcGwsnxRJc@ itaG_s}xRcCp@cClC aeuGsgxxRTT' +
  ' o{tGkrwxRH`H g|rGu`uxRgBlAU`B e`sGe{txR_CxGKtCjCp[KjD q`sGwksxRE\\ w_zF{{pxRsFmCwC{F ewfGc{zxReEsH k}fGwd{xRdLiIpc@oC u`hGqfzxRb@e@ akyGecrxRsCsD }{`' +
  'Gqd}xR`DaKwEA o`wGabyxRvCtBfJP qjbG}t}xRDK ajbG{u}xRHG ikaG}}rxRBa@ sqaG}p{xRcAu@R[ w|`GgnfyRm@JnNtmAaD`@zEbe@ wkaGozrxRHsA owyGchsxRaByJ_@B _axGmsoxR' +
  'KwGcEeNm@M mzwGoinxRmCwLu@iX u}tGgfwxRo]q@kD~@qG_@ opzGailxR^E oozGgilxRdCu@ kduG}fxxRlGfJVnG i|cGk~|xRWB _ieGqs{xRsA? u`hGqfzxRf@i@ }rkG}vkxR?C {zwG_' +
  'gnxRFA y`xGecnxRZ[ eflGkpdxRi@k@]V cblGojdxRaC{D salGeidxROi@ i{zFuywxR{CrKcFq@wCp@ k}zFchxxRs@zA uznGcmuyRpBv@Er@ uznGcmuyRpBv@Er@ uznGcmuyRpBv@Er@ c' +
  'cgGsbbyRR}@eTaH{^qGsAmAuA{Fy@I _pcG}zayReJbC}TzI qpzFkauxRtAO upzFiauxRBA wkzFofuxRP|@ cmzFqiuxRj@h@ kozFejuxR?F wkzFghuxRBD o{}Fo|}xR|BcBKeAmDcFjAoB ' +
  'mznGsmuyRGN mznGsmuyRGN mznGsmuyRGN _ovGe}xxR?_@nC?tBl@pH~Gh@nF~CO {a_GanmxRbMwP`B{D ip`Gu{jxR~Yyd@rE}EbAgE irdGepcxR[DZgA waxGuroxRVW {exGi{mxRLW gnz' +
  'GgulxRdCeM^eIiFw`@ iplGq|hxRmCyH gvlGyiixRo@wC uwlGyuixRXaB qhyGo`rxRoAuA }lbGyesxRl@F kghGiplyRe@nEcDX_By@_@mARaE }mbGcfsxR^H o{nGs|exRHuA o}nGuqfxRi' +
  '@gB y~nG}tfxRUkA c`bGan}xR`DbC azaG}j}xRaDgC okbGqesxRVD os`Gku}xRiCf@kYT knbGwi}xRuAl@kAe@ msbGoi}xRAV ihbGcj}xRqBlC_BkA {dlGyrjxRrDiG otlGu}ixRdC}D ' +
  'oh}FgwixRNQ mi}FguixRj@[ m}zFm}txRhHlA ctzF_{txR`AO wrpGepayRcBD ikbGykzxRlJiT wh{Fw}txRz@B arzFo{txRBB }qzFk{txRj@H qpzFa{txRbJjC mezFuvtxRXR sdzFavt' +
  'xRdHdF }zyFsotxRDM c`yFc|sxRjI|C m{yF{ntxRNW }c{FgqpxRs@Q whmGmlexRkB}I glmGuwexRq@oD unmGo~exReCp@sLP mhmGmkexRI_@ _a`GucpyR`D`E|BrH aboGwagxRkA_@Cs@' +
  ' ognG_{exRVU mrrGykdyR`AsB_BH a{nGcnuyRcBfDoAjK sdnGihwyRyBtA qanGijwyRwAv@ iekG{lxyRwBaDs@@_HfDg[rJqRtDgEtCyKxCsIfF agmGe`kyR_@eA}@HkM}EaAkC}As@~BiB[' +
  'm@_DUoA|@ {twGc{jxRVf@ ctwG{yjxRi@`@ muwGyxjxRMH a{tG{fwxRsAR ivzG}kvxRHJ _ibGwmzxRLY {uwGoxjxReD^ o}wGkwjxRS? c~wGkwjxRyC@ }bxGiwjxReBC?g@ cfxGuxjxRa' +
  'FI emxG_yjxR{@D q{wGmwjxR}@@ igwGs{lxRz@o@ cmwGqulxRPO oaoGgagxRQO';
