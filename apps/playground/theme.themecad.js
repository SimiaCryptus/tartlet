// ThemeCAD theme module for Tartlet Playground.
// Open in https://pcad.cognotik.com/ or solve directly with:
//   node .themecad/themecad.mjs solve theme.themecad.js --strict --json
export default {
  project: 'Tartlet Playground',

  output: {
    css: 'src/tokens.css',
    manifest: 'src/themes.js',
    prefix: 'color-',
    format: 'oklch',
    scope: ':root',
    switchMode: ['media', 'attribute'],
    defaultTheme: 'light',
    fallback: false,
  },

  pcad: `# Tartlet Playground — aurora glass palette (light, dark & studio themes)
space oklab
units none deg
gamut srgb

# ---- variables ----------------------------------------------------------
var surface1StepL = -0.022          # L(surface1) - L(canvas): tinted panel recess in light, lift in dark
var surface2StepL =  0.015          # L(surface2) - L(canvas): elevated card surface
var surface1C     =  0.020          # surface1 chroma
var surface2C     =  0.004          # surface2 chroma
var textL         =  0.220          # primary foreground lightness
var textC         =  0.022          # primary foreground chroma
var mutedL        =  0.505          # secondary muted text lightness (AA >= 4.5)
var mutedC        =  0.025          # secondary muted text chroma
var borderL       =  0.540          # border lightness (contrast >= 3 on canvas)
var borderC       =  0.045          # border chroma
var codeStepL     =  0.042          # L(codeSurface) - L(codeBg)
var codeTextL     =  0.945          # code editor foreground lightness
var okL           =  0.560          # semantic success lightness
var okC           =  0.140          # semantic success chroma
var warnL         =  0.550          # semantic warning lightness
var warnC         =  0.130          # semantic warning chroma
var errL          =  0.540          # semantic danger lightness
var errC          =  0.185          # semantic danger chroma
var skyL          =  0.740          # aurora sky accent lightness
var skyC          =  0.135          # aurora sky accent chroma

# ---- inputs (anchors & orientation points) ------------------------------
point canvas       at #fff8f3                   anchor      label "canvas"
point brand        at #ff4f6d                   anchor      label "brand"
point accentWarm   at #ffa45b                   anchor      label "accent-warm"
point accentViolet at #8b5cf6                   anchor      label "accent-violet"
point codeBg       at #1a1117                   anchor      label "code-bg"
point surfaceTint  at oklch(95.5% 0.020 45)     orientation
point readingGray  at oklch(50.5% 0.025 348)    orientation
point codeTint     at oklch(22.0% 0.025 335)    orientation

# ---- outputs (seeds = observed light values) ----------------------------
point surface1     at #fdeee6                   derived     label "surface-1"
point surface2     at #ffffff                   derived     label "surface-2"
point text         at #23161a                   derived     label "text"
point textMuted    at #705c66                   derived     label "text-muted"
point border       at #7e606b                   derived     label "border"
point accentSky    at #38bdf8                   derived     label "accent-sky"
point codeSurface  at #24161f                   derived     label "code-surface"
point codeText     at #fbeee6                   derived     label "code-text"
point success      at #118a5b                   derived     label "success"
point warning      at #9f6300                   derived     label "warning"
point danger       at #d42642                   derived     label "danger"

# ---- surface ramp -------------------------------------------------------
dL canvas surface1 = surface1StepL
dL canvas surface2 = surface2StepL
lock H surfaceTint surface1 surface2
C surface1 = surface1C
C surface2 = surface2C

# ---- text & border reading family ---------------------------------------
lock H readingGray text textMuted border
L text = textL
C text = textC
L textMuted = mutedL
C textMuted = mutedC
L border = borderL
C border = borderC
contrast text canvas >= 7
contrast text surface1 >= 7
contrast text surface2 >= 7
contrast textMuted canvas >= 4.5
contrast textMuted surface1 >= 4.5
contrast textMuted surface2 >= 4.5
contrast border canvas >= 3

# ---- code editor surface & text -----------------------------------------
dL codeBg codeSurface = codeStepL
lock H codeTint codeSurface codeText
C codeSurface = 0.024
L codeText = codeTextL
C codeText = 0.018
contrast codeText codeBg >= 7
contrast codeText codeSurface >= 7

# ---- aurora sky & semantic status colors --------------------------------
H accentSky = 230
L accentSky = skyL
C accentSky = skyC

H success = 160
L success = okL
C success = okC
contrast success canvas >= 4.5
contrast success surface2 >= 4.5

H warning = 72
L warning = warnL
C warning = warnC
contrast warning canvas >= 4.5
contrast warning surface2 >= 4.5

H danger = 16
L danger = errL
C danger = errC
contrast danger canvas >= 4.5
contrast danger surface2 >= 4.5

# ---- themes (13 standardized palettes aligned with GitScope) ------------
theme light {
  canvas       at #fff8f3
  brand        at #ff4f6d
  accentWarm   at #ffa45b
  accentViolet at #8b5cf6
  codeBg       at #1a1117
  surfaceTint  at oklch(95.5% 0.020 45)
  readingGray  at oklch(50.5% 0.025 348)
  codeTint     at oklch(22.0% 0.025 335)
}

theme warm {
  # Warm antique linen & kraft-paper canvas with pine-emerald & terracotta-plum
  canvas       at oklch(91.5% 0.036 76)
  brand        at oklch(46.0% 0.150 152)
  accentWarm   at oklch(62.0% 0.140 62)
  accentViolet at oklch(48.0% 0.135 322)
  codeBg       at #1e1b18
  surfaceTint  at oklch(88.0% 0.044 74)
  readingGray  at oklch(44.0% 0.030 64)
  codeTint     at oklch(24.0% 0.018 68)
  var surface1StepL = -0.028
  var surface2StepL =  0.035
  var surface1C     =  0.044
  var surface2C     =  0.016
  var textL         =  0.220
  var textC         =  0.030
  var mutedL        =  0.455
  var mutedC        =  0.030
  var borderL       =  0.540
  var borderC       =  0.030
  var codeStepL     =  0.042
  var codeTextL     =  0.940
  var okL           =  0.490
  var okC           =  0.130
  var warnL         =  0.500
  var warnC         =  0.125
  var errL          =  0.490
  var errC          =  0.175
  var skyL          =  0.650
  var skyC          =  0.115
  surface1    at oklch(88.7% 0.044 74)
  surface2    at oklch(95.0% 0.016 74)
  text        at oklch(22.0% 0.030 64)
  textMuted   at oklch(45.5% 0.030 64)
  border      at oklch(54.0% 0.030 64)
  accentSky   at oklch(65.0% 0.115 230)
  codeSurface at #292420
  codeText    at #f4efe6
  success     at oklch(49.0% 0.130 160)
  warning     at oklch(50.0% 0.125 72)
  danger      at oklch(49.0% 0.175 16)
}

theme sakura {
  # Cherry-blossom petal-pink canvas with crimson-cherry & matcha jade
  canvas       at oklch(90.0% 0.054 352)
  brand        at oklch(46.0% 0.195 356)
  accentWarm   at oklch(62.0% 0.145 34)
  accentViolet at oklch(48.0% 0.125 162)
  codeBg       at #1d1018
  surfaceTint  at oklch(86.5% 0.062 350)
  readingGray  at oklch(42.0% 0.034 346)
  codeTint     at oklch(23.0% 0.026 346)
  var surface1StepL = -0.028
  var surface2StepL =  0.035
  var surface1C     =  0.060
  var surface2C     =  0.022
  var textL         =  0.210
  var textC         =  0.034
  var mutedL        =  0.435
  var mutedC        =  0.034
  var borderL       =  0.525
  var borderC       =  0.034
  var codeStepL     =  0.042
  var codeTextL     =  0.945
  var okL           =  0.480
  var okC           =  0.130
  var warnL         =  0.490
  var warnC         =  0.125
  var errL          =  0.485
  var errC          =  0.175
  var skyL          =  0.660
  var skyC          =  0.115
  surface1    at oklch(87.2% 0.060 350)
  surface2    at oklch(93.5% 0.022 350)
  text        at oklch(21.0% 0.034 346)
  textMuted   at oklch(43.5% 0.034 346)
  border      at oklch(52.5% 0.034 346)
  accentSky   at oklch(66.0% 0.115 230)
  codeSurface at #2b1824
  codeText    at #f9edf4
  success     at oklch(48.0% 0.130 160)
  warning     at oklch(49.0% 0.125 72)
  danger      at oklch(48.5% 0.175 16)
}

theme oceanic {
  # Luminous sea-glass & coastal lagoon canvas with deep cobalt & tangerine
  canvas       at oklch(89.5% 0.050 216)
  brand        at oklch(45.0% 0.175 252)
  accentWarm   at oklch(62.0% 0.145 50)
  accentViolet at oklch(50.0% 0.130 200)
  codeBg       at #0b1922
  surfaceTint  at oklch(86.0% 0.058 220)
  readingGray  at oklch(42.0% 0.032 232)
  codeTint     at oklch(21.0% 0.026 222)
  var surface1StepL = -0.028
  var surface2StepL =  0.035
  var surface1C     =  0.056
  var surface2C     =  0.020
  var textL         =  0.210
  var textC         =  0.032
  var mutedL        =  0.430
  var mutedC        =  0.032
  var borderL       =  0.520
  var borderC       =  0.032
  var codeStepL     =  0.042
  var codeTextL     =  0.945
  var okL           =  0.480
  var okC           =  0.130
  var warnL         =  0.490
  var warnC         =  0.125
  var errL          =  0.485
  var errC          =  0.175
  var skyL          =  0.660
  var skyC          =  0.120
  surface1    at oklch(86.7% 0.056 220)
  surface2    at oklch(93.0% 0.020 220)
  text        at oklch(21.0% 0.032 232)
  textMuted   at oklch(43.0% 0.032 232)
  border      at oklch(52.0% 0.032 232)
  accentSky   at oklch(66.0% 0.120 230)
  codeSurface at #122735
  codeText    at #ebf6fb
  success     at oklch(48.0% 0.130 160)
  warning     at oklch(49.0% 0.125 72)
  danger      at oklch(48.5% 0.175 16)
}

theme solarized {
  # Sunlit golden ochre parchment canvas with deep cyan-teal & magenta-rose
  canvas       at oklch(91.0% 0.064 92)
  brand        at oklch(44.0% 0.135 198)
  accentWarm   at oklch(60.0% 0.145 52)
  accentViolet at oklch(48.0% 0.140 350)
  codeBg       at #1a1810
  surfaceTint  at oklch(87.5% 0.072 88)
  readingGray  at oklch(44.0% 0.032 84)
  codeTint     at oklch(23.0% 0.022 86)
  var surface1StepL = -0.028
  var surface2StepL =  0.035
  var surface1C     =  0.068
  var surface2C     =  0.024
  var textL         =  0.215
  var textC         =  0.032
  var mutedL        =  0.445
  var mutedC        =  0.032
  var borderL       =  0.535
  var borderC       =  0.032
  var codeStepL     =  0.042
  var codeTextL     =  0.945
  var okL           =  0.485
  var okC           =  0.130
  var warnL         =  0.495
  var warnC         =  0.125
  var errL          =  0.490
  var errC          =  0.175
  var skyL          =  0.660
  var skyC          =  0.115
  surface1    at oklch(88.2% 0.068 88)
  surface2    at oklch(94.5% 0.024 88)
  text        at oklch(21.5% 0.032 84)
  textMuted   at oklch(44.5% 0.032 84)
  border      at oklch(53.5% 0.032 84)
  accentSky   at oklch(66.0% 0.115 230)
  codeSurface at #272418
  codeText    at #f7f3e4
  success     at oklch(48.5% 0.130 160)
  warning     at oklch(49.5% 0.125 72)
  danger      at oklch(49.0% 0.175 16)
}

theme lavender {
  # Dreamy wisteria-lilac canvas with royal amethyst & warm olive-gold
  canvas       at oklch(89.0% 0.056 294)
  brand        at oklch(44.5% 0.200 288)
  accentWarm   at oklch(60.0% 0.125 92)
  accentViolet at oklch(48.0% 0.175 316)
  codeBg       at #161124
  surfaceTint  at oklch(85.5% 0.064 292)
  readingGray  at oklch(42.0% 0.036 288)
  codeTint     at oklch(22.0% 0.030 290)
  var surface1StepL = -0.028
  var surface2StepL =  0.035
  var surface1C     =  0.060
  var surface2C     =  0.022
  var textL         =  0.205
  var textC         =  0.036
  var mutedL        =  0.425
  var mutedC        =  0.036
  var borderL       =  0.515
  var borderC       =  0.036
  var codeStepL     =  0.042
  var codeTextL     =  0.945
  var okL           =  0.475
  var okC           =  0.130
  var warnL         =  0.485
  var warnC         =  0.125
  var errL          =  0.480
  var errC          =  0.175
  var skyL          =  0.660
  var skyC          =  0.115
  surface1    at oklch(86.2% 0.060 292)
  surface2    at oklch(92.5% 0.022 292)
  text        at oklch(20.5% 0.036 288)
  textMuted   at oklch(42.5% 0.036 288)
  border      at oklch(51.5% 0.036 288)
  accentSky   at oklch(66.0% 0.115 230)
  codeSurface at #221b36
  codeText    at #f3efff
  success     at oklch(47.5% 0.130 160)
  warning     at oklch(48.5% 0.125 72)
  danger      at oklch(48.0% 0.175 16)
}

theme dark {
  canvas       at #0e0a12
  brand        at #ff4f6d
  accentWarm   at #ffa45b
  accentViolet at #8b5cf6
  codeBg       at #0b070d
  surfaceTint  at oklch(20.0% 0.024 312)
  readingGray  at oklch(70.0% 0.026 338)
  codeTint     at oklch(18.0% 0.022 325)
  var surface1StepL = 0.040
  var surface2StepL = 0.058
  var surface1C     = 0.024
  var surface2C     = 0.026
  var textL         = 0.950
  var textC         = 0.014
  var mutedL        = 0.710
  var mutedC        = 0.028
  var borderL       = 0.560
  var borderC       = 0.036
  var codeStepL     = 0.044
  var codeTextL     = 0.945
  var okL           = 0.760
  var okC           = 0.145
  var warnL         = 0.800
  var warnC         = 0.140
  var errL          = 0.710
  var errC          = 0.180
  var skyL          = 0.760
  var skyC          = 0.130
  surface1    at #18111d
  surface2    at #1b1420
  text        at #f7eef2
  textMuted   at #ad98a4
  border      at #7d6876
  accentSky   at #38bdf8
  codeSurface at #150d16
  codeText    at #fbeee6
  success     at #3dd69a
  warning     at #f0b44c
  danger      at #ff6b81
}

theme synthwave {
  # Royal ultraviolet-plum canvas with neon magenta & electric cyan
  canvas       at oklch(22.0% 0.095 292)
  brand        at #ff3b9a
  accentWarm   at #ffbe3b
  accentViolet at #36d6ff
  codeBg       at oklch(16.0% 0.085 292)
  surfaceTint  at oklch(28.0% 0.105 288)
  readingGray  at oklch(76.0% 0.035 295)
  codeTint     at oklch(20.0% 0.085 290)
  var surface1StepL = 0.045
  var surface2StepL = 0.068
  var surface1C     = 0.098
  var surface2C     = 0.102
  var textL         = 0.955
  var textC         = 0.018
  var mutedL        = 0.760
  var mutedC        = 0.035
  var borderL       = 0.600
  var borderC       = 0.045
  var codeStepL     = 0.046
  var codeTextL     = 0.950
  var okL           = 0.800
  var okC           = 0.150
  var warnL         = 0.840
  var warnC         = 0.145
  var errL          = 0.745
  var errC          = 0.175
  var skyL          = 0.790
  var skyC          = 0.140
  surface1    at oklch(26.5% 0.098 288)
  surface2    at oklch(28.8% 0.102 288)
  text        at oklch(95.5% 0.018 295)
  textMuted   at oklch(76.0% 0.035 295)
  border      at oklch(60.0% 0.045 295)
  accentSky   at oklch(79.0% 0.140 230)
  codeSurface at oklch(20.6% 0.024 290)
  codeText    at oklch(95.0% 0.018 290)
  success     at oklch(80.0% 0.150 160)
  warning     at oklch(84.0% 0.145 72)
  danger      at oklch(74.5% 0.175 16)
}

theme cyberAmber {
  # Roasted umber-bronze canvas with molten amber gold & cobalt
  canvas       at oklch(23.0% 0.065 48)
  brand        at oklch(82.5% 0.175 84)
  accentWarm   at oklch(76.0% 0.165 48)
  accentViolet at oklch(78.0% 0.130 244)
  codeBg       at oklch(17.0% 0.055 48)
  surfaceTint  at oklch(29.0% 0.072 54)
  readingGray  at oklch(76.0% 0.032 68)
  codeTint     at oklch(21.0% 0.055 52)
  var surface1StepL = 0.044
  var surface2StepL = 0.066
  var surface1C     = 0.068
  var surface2C     = 0.072
  var textL         = 0.955
  var textC         = 0.018
  var mutedL        = 0.765
  var mutedC        = 0.032
  var borderL       = 0.600
  var borderC       = 0.038
  var codeStepL     = 0.044
  var codeTextL     = 0.945
  var okL           = 0.800
  var okC           = 0.145
  var warnL         = 0.840
  var warnC         = 0.140
  var errL          = 0.750
  var errC          = 0.175
  var skyL          = 0.785
  var skyC          = 0.130
  surface1    at oklch(27.4% 0.068 54)
  surface2    at oklch(29.6% 0.072 54)
  text        at oklch(95.5% 0.018 68)
  textMuted   at oklch(76.5% 0.032 68)
  border      at oklch(60.0% 0.038 68)
  accentSky   at oklch(78.5% 0.130 230)
  codeSurface at oklch(21.4% 0.024 52)
  codeText    at oklch(94.5% 0.018 52)
  success     at oklch(80.0% 0.145 160)
  warning     at oklch(84.0% 0.140 72)
  danger      at oklch(75.0% 0.175 16)
}

theme nordic {
  # Deep twilight fjord blue canvas with glacial cyan & aurora coral
  canvas       at oklch(24.5% 0.072 244)
  brand        at oklch(84.0% 0.135 198)
  accentWarm   at oklch(80.0% 0.145 18)
  accentViolet at oklch(78.0% 0.130 265)
  codeBg       at oklch(18.0% 0.062 244)
  surfaceTint  at oklch(30.5% 0.078 238)
  readingGray  at oklch(77.0% 0.028 232)
  codeTint     at oklch(22.0% 0.062 240)
  var surface1StepL = 0.042
  var surface2StepL = 0.064
  var surface1C     = 0.074
  var surface2C     = 0.078
  var textL         = 0.955
  var textC         = 0.016
  var mutedL        = 0.775
  var mutedC        = 0.028
  var borderL       = 0.610
  var borderC       = 0.034
  var codeStepL     = 0.044
  var codeTextL     = 0.945
  var okL           = 0.810
  var okC           = 0.145
  var warnL         = 0.850
  var warnC         = 0.135
  var errL          = 0.760
  var errC          = 0.170
  var skyL          = 0.790
  var skyC          = 0.130
  surface1    at oklch(28.7% 0.074 238)
  surface2    at oklch(30.9% 0.078 238)
  text        at oklch(95.5% 0.016 232)
  textMuted   at oklch(77.5% 0.028 232)
  border      at oklch(61.0% 0.034 232)
  accentSky   at oklch(79.0% 0.130 230)
  codeSurface at oklch(22.4% 0.024 240)
  codeText    at oklch(94.5% 0.018 240)
  success     at oklch(81.0% 0.145 160)
  warning     at oklch(85.0% 0.135 72)
  danger      at oklch(76.0% 0.170 16)
}

theme emerald {
  # Lush botanical pine-malachite canvas with sunlit jade & wild orchid
  canvas       at oklch(23.5% 0.068 164)
  brand        at oklch(84.0% 0.165 142)
  accentWarm   at oklch(82.0% 0.145 78)
  accentViolet at oklch(79.0% 0.140 317)
  codeBg       at oklch(17.5% 0.058 164)
  surfaceTint  at oklch(29.5% 0.074 160)
  readingGray  at oklch(76.0% 0.028 158)
  codeTint     at oklch(21.5% 0.058 160)
  var surface1StepL = 0.042
  var surface2StepL = 0.064
  var surface1C     = 0.070
  var surface2C     = 0.074
  var textL         = 0.955
  var textC         = 0.016
  var mutedL        = 0.765
  var mutedC        = 0.028
  var borderL       = 0.600
  var borderC       = 0.034
  var codeStepL     = 0.044
  var codeTextL     = 0.945
  var okL           = 0.805
  var okC           = 0.145
  var warnL         = 0.845
  var warnC         = 0.140
  var errL          = 0.755
  var errC          = 0.170
  var skyL          = 0.785
  var skyC          = 0.125
  surface1    at oklch(27.7% 0.070 160)
  surface2    at oklch(29.9% 0.074 160)
  text        at oklch(95.5% 0.016 158)
  textMuted   at oklch(76.5% 0.028 158)
  border      at oklch(60.0% 0.034 158)
  accentSky   at oklch(78.5% 0.125 230)
  codeSurface at oklch(21.9% 0.024 160)
  codeText    at oklch(94.5% 0.018 160)
  success     at oklch(80.5% 0.145 160)
  warning     at oklch(84.5% 0.140 72)
  danger      at oklch(75.5% 0.170 16)
}

theme crimson {
  # Deep burgundy-garnet velvet canvas with molten tangerine & electric aqua
  canvas       at oklch(22.5% 0.082 16)
  brand        at oklch(78.0% 0.185 42)
  accentWarm   at oklch(84.0% 0.145 78)
  accentViolet at oklch(82.0% 0.125 200)
  codeBg       at oklch(16.5% 0.070 16)
  surfaceTint  at oklch(28.5% 0.088 20)
  readingGray  at oklch(76.0% 0.028 24)
  codeTint     at oklch(20.5% 0.070 20)
  var surface1StepL = 0.044
  var surface2StepL = 0.066
  var surface1C     = 0.084
  var surface2C     = 0.088
  var textL         = 0.955
  var textC         = 0.016
  var mutedL        = 0.765
  var mutedC        = 0.028
  var borderL       = 0.600
  var borderC       = 0.034
  var codeStepL     = 0.044
  var codeTextL     = 0.945
  var okL           = 0.805
  var okC           = 0.145
  var warnL         = 0.845
  var warnC         = 0.140
  var errL          = 0.755
  var errC          = 0.170
  var skyL          = 0.790
  var skyC          = 0.125
  surface1    at oklch(26.9% 0.084 20)
  surface2    at oklch(29.1% 0.088 20)
  text        at oklch(95.5% 0.016 24)
  textMuted   at oklch(76.5% 0.028 24)
  border      at oklch(60.0% 0.034 24)
  accentSky   at oklch(79.0% 0.125 230)
  codeSurface at oklch(20.9% 0.024 20)
  codeText    at oklch(94.5% 0.018 24)
  success     at oklch(80.5% 0.145 160)
  warning     at oklch(84.5% 0.140 72)
  danger      at oklch(75.5% 0.170 16)
}

theme highContrast {
  canvas       at #030406
  brand        at #ff5277
  accentWarm   at #ffd166
  accentViolet at #9d7bff
  codeBg       at #020304
  surfaceTint  at oklch(16.0% 0.008 260)
  readingGray  at oklch(80.0% 0.006 260)
  codeTint     at oklch(14.0% 0.006 260)
  var surface1StepL = 0.055
  var surface2StepL = 0.085
  var surface1C     = 0.006
  var surface2C     = 0.008
  var textL         = 0.990
  var textC         = 0.002
  var mutedL        = 0.800
  var mutedC        = 0.008
  var borderL       = 0.680
  var borderC       = 0.010
  var codeStepL     = 0.055
  var codeTextL     = 0.990
  var okL           = 0.830
  var okC           = 0.160
  var warnL         = 0.870
  var warnC         = 0.150
  var errL          = 0.760
  var errC          = 0.190
  var skyL          = 0.840
  var skyC          = 0.130
  surface1    at #0f1116
  surface2    at #171a22
  text        at #fcfcfd
  textMuted   at #c2c6d0
  border      at #989da8
  accentSky   at #63d8ff
  codeSurface at #0c0e13
  codeText    at #fcfcfd
  success     at #4df0a8
  warning     at #ffd452
  danger      at #ff758f
}

solver gauss-newton iterations 60 tolerance 1e-6`,

  preview: {
    html: `<header class="bar"><span class="logo">TT</span><strong>Tartlet</strong><span class="tag">playground</span></header>
<div class="grid">
  <section class="card">
    <h3>Player</h3>
    <p>Deterministic Strudel-compatible music runtime. <span class="muted">Muted metadata text.</span></p>
    <p><span class="badge ok">No issues</span> <span class="badge warn">Warning</span> <span class="badge err">Error</span></p>
    <p><span class="btn">Apply</span></p>
  </section>
  <section class="card code">
    <pre><code>setcpm(120/4)\n$: s("bd*4, ~ sd ~ sd").gain(.8)</code></pre>
  </section>
</div>`,
    css: `body { margin: 0; padding: 20px; font: 14px/1.5 system-ui, sans-serif; background: var(--color-canvas); color: var(--color-text); }
.bar { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; }
.logo { display: inline-grid; place-items: center; width: 32px; height: 32px; border-radius: 10px; background: linear-gradient(135deg, var(--color-accent-violet), var(--color-brand), var(--color-accent-warm)); color: #fff; font-weight: 800; }
.tag { padding: 2px 8px; border-radius: 999px; background: var(--color-surface-1); color: var(--color-text-muted); font-size: 12px; border: 1px solid color-mix(in oklab, var(--color-border) 35%, transparent); }
.grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
.card { background: var(--color-surface-2); border: 1px solid color-mix(in oklab, var(--color-border) 35%, transparent); border-radius: 14px; padding: 14px; }
.muted { color: var(--color-text-muted); }
.badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; background: var(--color-surface-1); }
.ok { color: var(--color-success); }
.warn { color: var(--color-warning); }
.err { color: var(--color-danger); }
.btn { display: inline-block; padding: 6px 14px; border-radius: 999px; color: #fff; font-weight: 600; background: linear-gradient(135deg, var(--color-accent-violet), var(--color-brand), var(--color-accent-warm)); }
.code { background: var(--color-code-bg); color: var(--color-code-text); }
.code pre { margin: 0; font-family: ui-monospace, monospace; }`,
  },
};
