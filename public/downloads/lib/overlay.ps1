param(
  [string]$IconPath = "",
  [string]$ServerUrl = "http://localhost:3000"
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$screen = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea

function New-RoundRectPath([int]$x, [int]$y, [int]$w, [int]$h, [int]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

function Emit-Msg([string]$msg) {
  [Console]::Out.WriteLine($msg)
  [Console]::Out.Flush()
}

# Load real Omnichat logo PNG if available
$logoBitmap = $null
if ($IconPath -and (Test-Path $IconPath)) {
  try {
    $rawImg = [System.Drawing.Image]::FromFile($IconPath)
    $logoBitmap = New-Object System.Drawing.Bitmap($rawImg)
    $rawImg.Dispose()
  } catch { $logoBitmap = $null }
}

# ── 1. Floating Omnichat Logo Bubble (60x60) ─────────────────────────────────
$bubbleSize = 60
$bubble = New-Object System.Windows.Forms.Form
$bubble.Text = "Omnichat AI"
$bubble.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
$bubble.TopMost = $true
$bubble.ShowInTaskbar = $false
$bubble.Width = $bubbleSize
$bubble.Height = $bubbleSize
$bubble.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$bubble.Left = $screen.Right - $bubbleSize - 16
$bubble.Top = [int]($screen.Top + ($screen.Height / 2) - 30)
$bubble.BackColor = [System.Drawing.Color]::FromArgb(15, 23, 42)
$bgPath = New-Object System.Drawing.Drawing2D.GraphicsPath
$bgPath.AddEllipse(1, 1, $bubbleSize - 2, $bubbleSize - 2)
$bubble.Region = New-Object System.Drawing.Region($bgPath)

$script:isHovered = $false
$script:panelOpen = $false
$script:dragging = $false
$script:moved = $false
$script:overCloseZone = $false
$script:dragOffsetX = 0
$script:dragOffsetY = 0

$bubble.Add_Paint({
  param($sender, $e)
  $g = $e.Graphics
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.Clear([System.Drawing.Color]::FromArgb(10, 15, 30))

  if ($logoBitmap) {
    $clipPath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $clipPath.AddEllipse(3, 3, $bubbleSize - 6, $bubbleSize - 6)
    $g.SetClip($clipPath)
    $g.DrawImage($logoBitmap, 3, 3, $bubbleSize - 6, $bubbleSize - 6)
    $g.ResetClip()
    $clipPath.Dispose()
  } else {
    $gradBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
      (New-Object System.Drawing.Point(0, 0)),
      (New-Object System.Drawing.Point($bubbleSize, $bubbleSize)),
      [System.Drawing.Color]::FromArgb(16, 185, 129),
      [System.Drawing.Color]::FromArgb(99, 102, 241)
    )
    $g.FillEllipse($gradBrush, 3, 3, $bubbleSize - 6, $bubbleSize - 6)
    $gradBrush.Dispose()
    $font = New-Object System.Drawing.Font("Segoe UI", 22, [System.Drawing.FontStyle]::Bold)
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $g.DrawString("O", $font, [System.Drawing.Brushes]::White, (New-Object System.Drawing.RectangleF(0, 0, $bubbleSize, $bubbleSize)), $sf)
    $font.Dispose()
  }

  $ringColor = if ($script:panelOpen) { [System.Drawing.Color]::FromArgb(16, 185, 129) }
               elseif ($script:isHovered) { [System.Drawing.Color]::FromArgb(56, 189, 248) }
               else { [System.Drawing.Color]::FromArgb(99, 102, 241) }
  $pen = New-Object System.Drawing.Pen($ringColor, 3.2)
  $g.DrawEllipse($pen, 2, 2, $bubbleSize - 5, $bubbleSize - 5)
  $pen.Dispose()

  $dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(16, 185, 129))
  $g.FillEllipse($dotBrush, $bubbleSize - 17, $bubbleSize - 17, 12, 12)
  $dotBorder = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(10, 15, 30), 2)
  $g.DrawEllipse($dotBorder, $bubbleSize - 17, $bubbleSize - 17, 12, 12)
  $dotBrush.Dispose()
  $dotBorder.Dispose()
})

$tip = New-Object System.Windows.Forms.ToolTip
$tip.SetToolTip($bubble, "Omnichat AI — Click to open • Drag to bottom (X) to remove • Alt+L restores")

# ── 2. Mobile Chat-Head Drag-to-Close Drop Target (×) ────────────────────────
$closeSize = 76
$closeZone = New-Object System.Windows.Forms.Form
$closeZone.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
$closeZone.TopMost = $true
$closeZone.ShowInTaskbar = $false
$closeZone.Width = $closeSize
$closeZone.Height = $closeSize
$closeZone.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$closeZone.Left = [int]($screen.Left + ($screen.Width / 2) - ($closeSize / 2))
$closeZone.Top = $screen.Bottom - $closeSize - 32
$closeZone.BackColor = [System.Drawing.Color]::FromArgb(30, 41, 59)
$closeZone.Opacity = 0.96
$cPath = New-Object System.Drawing.Drawing2D.GraphicsPath
$cPath.AddEllipse(0, 0, $closeSize, $closeSize)
$closeZone.Region = New-Object System.Drawing.Region($cPath)

$closeZone.Add_Paint({
  param($sender, $e)
  $g = $e.Graphics
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $fill = if ($script:overCloseZone) { [System.Drawing.Color]::FromArgb(220, 38, 38) } else { [System.Drawing.Color]::FromArgb(15, 23, 42) }
  $ring = if ($script:overCloseZone) { [System.Drawing.Color]::FromArgb(254, 202, 202) } else { [System.Drawing.Color]::FromArgb(239, 68, 68) }
  $g.Clear($fill)
  $p = New-Object System.Drawing.Pen($ring, 3.5)
  $g.DrawEllipse($p, 3, 3, $closeSize - 7, $closeSize - 7)
  $p.Dispose()
  $xp = New-Object System.Drawing.Pen([System.Drawing.Color]::White, 4)
  $xp.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $xp.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $m = 26
  $g.DrawLine($xp, $m, $m, $closeSize - $m, $closeSize - $m)
  $g.DrawLine($xp, $closeSize - $m, $m, $m, $closeSize - $m)
  $xp.Dispose()
})

# ── 3. Sleek Modern Quick Action Panel (No 'Open AI App' button!) ────────────
$panelW = 264
$panelH = 356
$panel = New-Object System.Windows.Forms.Form
$panel.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
$panel.TopMost = $true
$panel.ShowInTaskbar = $false
$panel.Width = $panelW
$panel.Height = $panelH
$panel.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$panel.BackColor = [System.Drawing.Color]::FromArgb(11, 16, 32)
$pPath = New-RoundRectPath 0 0 $panelW $panelH 20
$panel.Region = New-Object System.Drawing.Region($pPath)

$panel.Add_Paint({
  param($sender, $e)
  $g = $e.Graphics
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  # Header gradient strip
  $hdrBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.Point(0, 0)),
    (New-Object System.Drawing.Point($panelW, 62)),
    [System.Drawing.Color]::FromArgb(20, 31, 61),
    [System.Drawing.Color]::FromArgb(11, 16, 32)
  )
  $g.FillRectangle($hdrBrush, 0, 0, $panelW, 62)
  $hdrBrush.Dispose()

  # Crisp logo inside header
  if ($logoBitmap) {
    $lc = New-Object System.Drawing.Drawing2D.GraphicsPath
    $lc.AddEllipse(14, 14, 34, 34)
    $g.SetClip($lc)
    $g.DrawImage($logoBitmap, 14, 14, 34, 34)
    $g.ResetClip()
    $lc.Dispose()
    $lp = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(16, 185, 129), 1.8)
    $g.DrawEllipse($lp, 14, 14, 34, 34)
    $lp.Dispose()
  }

  # Outer glowing card border
  $borderPath = New-RoundRectPath 1 1 ($panelW - 2) ($panelH - 2) 19
  $bp = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(71, 85, 105), 1.5)
  $g.DrawPath($bp, $borderPath)
  $bp.Dispose()
  $borderPath.Dispose()

  # Subtle divider under header
  $div = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(30, 41, 59), 1)
  $g.DrawLine($div, 14, 62, $panelW - 14, 62)
  $div.Dispose()
})

$titleLbl = New-Object System.Windows.Forms.Label
$titleLbl.Text = "Omnichat AI"
$titleLbl.BackColor = [System.Drawing.Color]::Transparent
$titleLbl.ForeColor = [System.Drawing.Color]::White
$titleLbl.Font = New-Object System.Drawing.Font("Segoe UI", 10.5, [System.Drawing.FontStyle]::Bold)
$titleLbl.Location = New-Object System.Drawing.Point(56, 13)
$titleLbl.Size = New-Object System.Drawing.Size(160, 20)
$panel.Controls.Add($titleLbl)

$subLbl = New-Object System.Windows.Forms.Label
$subLbl.Text = "●  Quick Panel  •  Alt+L to Restore"
$subLbl.BackColor = [System.Drawing.Color]::Transparent
$subLbl.ForeColor = [System.Drawing.Color]::FromArgb(52, 211, 153)
$subLbl.Font = New-Object System.Drawing.Font("Segoe UI", 7.5, [System.Drawing.FontStyle]::Bold)
$subLbl.Location = New-Object System.Drawing.Point(56, 33)
$subLbl.Size = New-Object System.Drawing.Size(172, 16)
$panel.Controls.Add($subLbl)

$hideXBtn = New-Object System.Windows.Forms.Button
$hideXBtn.Text = "×"
$hideXBtn.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
$hideXBtn.FlatAppearance.BorderSize = 0
$hideXBtn.BackColor = [System.Drawing.Color]::FromArgb(30, 41, 59)
$hideXBtn.ForeColor = [System.Drawing.Color]::FromArgb(203, 213, 225)
$hideXBtn.Font = New-Object System.Drawing.Font("Segoe UI", 11, [System.Drawing.FontStyle]::Bold)
$hideXBtn.Location = New-Object System.Drawing.Point(224, 15)
$hideXBtn.Size = New-Object System.Drawing.Size(26, 26)
$hideXBtn.Cursor = [System.Windows.Forms.Cursors]::Hand
$hideXBtn.Add_Click({
  $panel.Hide()
  $script:panelOpen = $false
  $bubble.Invalidate()
})
$panel.Controls.Add($hideXBtn)

function Position-Panel {
  $gap = 12
  $left = if ($bubble.Left -gt ($screen.Left + $screen.Width / 2)) {
    $bubble.Left - $panelW - $gap
  } else {
    $bubble.Right + $gap
  }
  $left = [Math]::Max($screen.Left + 8, [Math]::Min($screen.Right - $panelW - 8, $left))
  $top = [Math]::Max($screen.Top + 10, [Math]::Min($screen.Bottom - $panelH - 10, $bubble.Top - 130))
  $panel.Left = $left
  $panel.Top = $top
}

function Hide-BubbleAll {
  $panel.Hide()
  $closeZone.Hide()
  $bubble.Hide()
  $script:panelOpen = $false
  Emit-Msg "ACTION:hidden"
}

function Show-BubbleWithPanel([bool]$openPanel = $false) {
  $bubble.Show()
  $bubble.BringToFront()
  if ($openPanel) {
    Position-Panel
    $panel.Show()
    $panel.BringToFront()
    $script:panelOpen = $true
  }
  $bubble.Invalidate()
}

$actions = @(
  @{ label = "  ●   Start Live Voice Chat"; action = "open_live"; bg = @(5, 150, 105); hover = @(16, 185, 129); border = @(52, 211, 153); fg = @(255, 255, 255) },
  @{ label = "  ▣   Take PC Screenshot (720p)"; action = "screenshot"; bg = @(26, 36, 62); hover = @(38, 52, 88); border = @(51, 65, 85); fg = @(226, 232, 240) },
  @{ label = "  ▲   Notifications / Inbox"; action = "open_inbox"; bg = @(26, 36, 62); hover = @(38, 52, 88); border = @(51, 65, 85); fg = @(226, 232, 240) },
  @{ label = "  ◈   Open Dashboard"; action = "open_dashboard"; bg = @(67, 56, 202); hover = @(79, 70, 229); border = @(129, 140, 248); fg = @(255, 255, 255) },
  @{ label = "  ◌   Hide Icon (Alt+L / App Btn)"; action = "hide_bubble"; bg = @(30, 41, 59); hover = @(51, 65, 85); border = @(71, 85, 105); fg = @(203, 213, 225) },
  @{ label = "  ■   STOP All Tasks (Kill Switch)"; action = "kill_switch"; bg = @(185, 28, 28); hover = @(220, 38, 38); border = @(248, 113, 113); fg = @(255, 255, 255) }
)

$y = 74
foreach ($item in $actions) {
  $b = New-Object System.Windows.Forms.Button
  $b.Text = $item.label
  $b.Tag = $item.action
  $b.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
  $b.FlatAppearance.BorderSize = 1
  $b.FlatAppearance.BorderColor = [System.Drawing.Color]::FromArgb($item.border[0], $item.border[1], $item.border[2])
  $b.FlatAppearance.MouseOverBackColor = [System.Drawing.Color]::FromArgb($item.hover[0], $item.hover[1], $item.hover[2])
  $b.BackColor = [System.Drawing.Color]::FromArgb($item.bg[0], $item.bg[1], $item.bg[2])
  $b.ForeColor = [System.Drawing.Color]::FromArgb($item.fg[0], $item.fg[1], $item.fg[2])
  $b.Font = New-Object System.Drawing.Font("Segoe UI", 9, [System.Drawing.FontStyle]::Bold)
  $b.TextAlign = [System.Drawing.ContentAlignment]::MiddleLeft
  $b.Location = New-Object System.Drawing.Point(14, $y)
  $b.Size = New-Object System.Drawing.Size(236, 38)
  $b.Cursor = [System.Windows.Forms.Cursors]::Hand
  $b.Add_Click({
    param($s, $e)
    $act = [string]$s.Tag
    if ($act -eq "hide_bubble") {
      Hide-BubbleAll
    } else {
      $panel.Hide()
      $script:panelOpen = $false
      $bubble.Invalidate()
      Emit-Msg "ACTION:$act"
    }
  })
  $panel.Controls.Add($b)
  $y += 45
}

$footLbl = New-Object System.Windows.Forms.Label
$footLbl.Text = "Drag bubble to bottom × to remove"
$footLbl.BackColor = [System.Drawing.Color]::Transparent
$footLbl.ForeColor = [System.Drawing.Color]::FromArgb(100, 116, 139)
$footLbl.Font = New-Object System.Drawing.Font("Segoe UI", 7.2)
$footLbl.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
$footLbl.Location = New-Object System.Drawing.Point(14, 342)
$footLbl.Size = New-Object System.Drawing.Size(236, 12)
$panel.Controls.Add($footLbl)

# ── 4. Bubble Mouse Interactions ─────────────────────────────────────────────
$bubble.Add_MouseEnter({ $script:isHovered = $true; $bubble.Invalidate() })
$bubble.Add_MouseLeave({ $script:isHovered = $false; $bubble.Invalidate() })

$bubble.Add_MouseDown({
  param($s, $e)
  if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Right) {
    Hide-BubbleAll
    return
  }
  $script:dragging = $true
  $script:moved = $false
  $script:overCloseZone = $false
  $script:dragOffsetX = [System.Windows.Forms.Cursor]::Position.X - $bubble.Left
  $script:dragOffsetY = [System.Windows.Forms.Cursor]::Position.Y - $bubble.Top
})

$bubble.Add_MouseMove({
  if (-not $script:dragging) { return }
  $nx = [System.Windows.Forms.Cursor]::Position.X - $script:dragOffsetX
  $ny = [System.Windows.Forms.Cursor]::Position.Y - $script:dragOffsetY
  if (([Math]::Abs($nx - $bubble.Left) + [Math]::Abs($ny - $bubble.Top)) -gt 5) {
    if (-not $script:moved) {
      $script:moved = $true
      $panel.Hide()
      $script:panelOpen = $false
      $closeZone.Show()
      $closeZone.BringToFront()
    }
  }
  if ($script:moved) {
    $bubble.Left = [Math]::Max($screen.Left + 4, [Math]::Min($screen.Right - $bubbleSize - 4, $nx))
    $bubble.Top = [Math]::Max($screen.Top + 4, [Math]::Min($screen.Bottom - $bubbleSize - 4, $ny))
    $bx = $bubble.Left + ($bubbleSize / 2)
    $by = $bubble.Top + ($bubbleSize / 2)
    $cx = $closeZone.Left + ($closeSize / 2)
    $cy = $closeZone.Top + ($closeSize / 2)
    $dist = [Math]::Sqrt([Math]::Pow($bx - $cx, 2) + [Math]::Pow($by - $cy, 2))
    $hit = $dist -lt 64
    if ($hit -ne $script:overCloseZone) {
      $script:overCloseZone = $hit
      $closeZone.Invalidate()
    }
  }
})

$bubble.Add_MouseUp({
  if (-not $script:dragging) { return }
  $script:dragging = $false
  $wasMoved = $script:moved
  $hitClose = $script:overCloseZone
  $script:moved = $false
  $script:overCloseZone = $false
  $closeZone.Hide()

  if ($wasMoved -and $hitClose) {
    Hide-BubbleAll
    return
  }

  if (-not $wasMoved) {
    if ($script:panelOpen) {
      $panel.Hide()
      $script:panelOpen = $false
    } else {
      Position-Panel
      $panel.Show()
      $panel.BringToFront()
      $script:panelOpen = $true
    }
    $bubble.Invalidate()
  }
})

# ── 5. Non-blocking Command Poll from Node (`SHOW` / `SHOW_ICON` / `HIDE`) ───
$cmdQueue = [System.Collections.Concurrent.ConcurrentQueue[string]]::new()
$rs = [runspacefactory]::CreateRunspace()
$rs.Open()
$psReader = [powershell]::Create()
$psReader.Runspace = $rs
$null = $psReader.AddScript({
  param($q)
  while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $q.Enqueue($line.Trim().ToUpperInvariant())
  }
}).AddArgument($cmdQueue)
$null = $psReader.BeginInvoke()

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 180
$timer.Add_Tick({
  $cmd = $null
  while ($cmdQueue.TryDequeue([ref]$cmd)) {
    if ($cmd -eq "SHOW") {
      Show-BubbleWithPanel $true
    } elseif ($cmd -eq "SHOW_ICON") {
      Show-BubbleWithPanel $false
    } elseif ($cmd -eq "HIDE") {
      Hide-BubbleAll
    } elseif ($cmd -eq "EXIT") {
      $timer.Stop()
      $bubble.Close()
    }
  }
})
$timer.Start()

Emit-Msg "OVERLAY_READY"
[System.Windows.Forms.Application]::Run($bubble)
