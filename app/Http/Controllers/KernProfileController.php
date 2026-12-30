<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Users\OwnAccount;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Throwable;

final class KernProfileController extends Controller
{
    public function __construct(private readonly OwnAccount $account) {}

    public function show(Request $request): JsonResponse
    {
        if ($request->query->count()) return $this->invalid(['request'=>['Unsupported profile parameter.']]);
        return response()->json($this->account->profile((int)$request->user()->id));
    }

    public function password(Request $request): JsonResponse
    {
        try {
            $actorId=(int)$request->user()->id;
            $this->account->sessionTable();
            $retry=$this->account->reserveAttempt($actorId);
            if ($retry>0) return response()->json(['message'=>'Too many password change attempts. Try again later.'],429,['Retry-After'=>(string)$retry]);
            if (!$request->isJson() || strlen($request->getContent())>8192 || $request->query->count()) {
                return $this->invalid(['request'=>['Submit only the supported password fields as JSON.']]);
            }
            $input=$request->json()->all();
            $errors=[];
            if (array_diff(array_keys($input),['current_password','password','password_confirmation'])) $errors['request']=['Unsupported password field.'];
            $current=$input['current_password']??null;
            if (!is_string($current)||$current===''||strlen($current)>1024||!mb_check_encoding($current,'UTF-8')) $errors['current_password']=['Enter your current password.'];
            $password=$input['password']??null;
            if (!is_string($password)||strlen($password)>72||!mb_check_encoding($password,'UTF-8')||mb_strlen($password,'UTF-8')<14||preg_match('/[\x00-\x1f\x7f]|\p{Cc}/u',$password)!==0||preg_match('/\S/u',$password)!==1) {
                $errors['password']=['Use at least 14 characters and at most 72 UTF-8 bytes, without control characters.'];
            }
            $confirmation=$input['password_confirmation']??null;
            if (!is_string($confirmation)||!is_string($password)||$confirmation!==$password) $errors['password_confirmation']=['Password confirmation must match exactly.'];
            if ($errors) return $this->invalid($errors);
            $result=$this->account->changePassword($actorId,$current,$password);
            if ($result==='incorrect') return $this->invalid(['current_password'=>['Current password is incorrect.']]);
            if ($result==='same') return $this->invalid(['password'=>['Choose a different password.']]);
            // The transaction already invalidated the persistent remember token and all actor sessions.
            // Avoid cycling the stale in-memory remember token on logout.
            Auth::guard('web')->logoutCurrentDevice();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
            return response()->json(['message'=>'Password changed. Sign in again.','redirect'=>'/login']);
        } catch (Throwable) {
            // Never report traces, flash inputs, or expose database bindings containing credentials.
            return response()->json(['message'=>'Password change is temporarily unavailable.'],503);
        }
    }

    private function invalid(array $errors): JsonResponse
    {
        return response()->json(['message'=>'Check the submitted fields.','errors'=>$errors],422);
    }
}
