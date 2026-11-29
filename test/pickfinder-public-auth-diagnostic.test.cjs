'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {interpret}=require('../scripts/pickfinder-public-auth-diagnostic.cjs');
test('classifies visible post-login evidence without inventing a cause',()=>{
 assert.equal(interpret({route:'sign_in',passwordField:true}),'password_form_still_visible');
 assert.equal(interpret({route:'sign_in',passwordField:true,genericError:true}),'password_form_with_unclassified_notice');
 assert.equal(interpret({credentialsRejected:true}),'credential_error_visible');
 assert.equal(interpret({challengeFrame:true}),'verification_surface_visible');
 assert.equal(interpret({codeField:true}),'verification_surface_visible');
 assert.equal(interpret({route:'other_origin'}),'off_origin_navigation_observed');
 assert.equal(interpret({}),'no_classified_completion_signal');
 assert.equal(interpret(null),'post_login_state_unavailable');
});
